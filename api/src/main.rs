use axum::{
    extract::{Query, Request, State},
    middleware::Next,
    routing::get,
    http::header,
    response::{IntoResponse, Response},
    http::StatusCode,
    Router,
    Json,
};
use moka::future::Cache;
use serde::{Deserialize, Serialize};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::PgPool;
use sqlx::FromRow;
use dotenvy::dotenv;
use std::env;
use std::str::FromStr;
use std::sync::Arc;
use std::time::Duration;
use similar::{ChangeTag, TextDiff};
use tokio::sync::Semaphore;

// Limits that keep a burst of slow requests from tying up the whole API (#21).
/// Postgres cancels any single query that runs longer than this.
const STATEMENT_TIMEOUT: &str = "2s";
/// How long a request waits for a free database connection before failing.
const POOL_ACQUIRE_TIMEOUT: Duration = Duration::from_secs(3);
/// Upper bound on the time spent handling any one request.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
/// Size of the database connection pool.
const MAX_DB_CONNECTIONS: u32 = 5;
/// Searches allowed at once. Kept below MAX_DB_CONNECTIONS so a flood of
/// searches always leaves connections free for the rest of the site.
const MAX_CONCURRENT_SEARCHES: usize = 3;
/// Longest search query accepted, in characters.
const MAX_SEARCH_QUERY_CHARS: usize = 200;
/// Memory budget for cached compare responses (#25). Entries are weighed by
/// size, since a large chapter's JSON is many times a small one's.
const COMPARE_CACHE_BYTES: u64 = 64 * 1024 * 1024;
/// Cached responses unused for this long are dropped.
const COMPARE_CACHE_IDLE: Duration = Duration::from_secs(86_400);

/// Compare response cache that holds at most `max_bytes` of keys and JSON.
fn compare_cache(max_bytes: u64) -> Cache<String, String> {
    Cache::builder()
        .weigher(|key: &String, json: &String| {
            u32::try_from(key.len() + json.len()).unwrap_or(u32::MAX)
        })
        .max_capacity(max_bytes)
        .time_to_idle(COMPARE_CACHE_IDLE)
        .build()
}

// 1. Define the shared Application State
#[derive(Serialize, Clone)]
pub struct DiffToken {
    pub text: String,
    pub has_diff: bool,
}

#[derive(Serialize)]
pub struct VerseDiffResponse {
    pub verse: i32,
    /// One entry per requested translation, in request order; the first is the
    /// base the others are compared with. Empty where a translation omits the verse.
    pub texts: Vec<Vec<DiffToken>>,
}

#[derive(Clone)]
struct AppState {
    db: PgPool,
    cache: Cache<String, String>,
    /// One permit per search allowed to run at the same time.
    search_slots: Arc<Semaphore>,
}

#[derive(Deserialize)]
struct CompareQuery {
    book: String,
    chapter: i32,
    /// The base translation: every other one is diffed against it.
    pub t1: String,
    pub t2: String,
    // Optional third and fourth columns (#34).
    pub t3: Option<String>,
    pub t4: Option<String>,
}

impl CompareQuery {
    /// The requested translations in column order, base first. Empty optional
    /// ones are skipped.
    fn translations(&self) -> Vec<&str> {
        let extra = [&self.t3, &self.t4].into_iter().flatten().filter(|t| !t.is_empty());
        [&self.t1, &self.t2].into_iter().chain(extra).map(String::as_str).collect()
    }
}

/// One verse as read from the database, with a text per requested translation.
#[derive(FromRow)]
struct VerseRow {
    verse: i32,
    text_1: Option<String>,
    text_2: Option<String>,
    text_3: Option<String>,
    text_4: Option<String>,
}

#[derive(Serialize, FromRow)]
pub struct TranslationResponse {
    pub code: String,
    pub name: String,
}

#[derive(Serialize, FromRow)]
pub struct BookInfo {
    pub book: String,
    pub chapter_count: i32,
}

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: String,
    pub t: Option<String>, // Optional translation filter
}

/// A search hit as read from the database; `highlight` is the ts_headline
/// snippet with matches wrapped in MATCH_START / MATCH_END.
#[derive(FromRow)]
struct SearchRow {
    book: String,
    chapter: i32,
    verse: i32,
    text: String,
    highlight: Option<String>,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub book: String,
    pub chapter: i32,
    pub verse: i32,
    pub text: String,
    /// The snippet to display, as plain-text pieces. The frontend renders these
    /// as text nodes, so no HTML from the database ever reaches the page (#23).
    pub highlight: Vec<HighlightSegment>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct HighlightSegment {
    pub text: String,
    /// True for a word that matched the search.
    pub matched: bool,
}

// ts_headline wraps matches in these instead of HTML tags. Control characters
// never occur in verse text, so they can't be confused with real content.
const MATCH_START: char = '\u{2}';
const MATCH_END: char = '\u{3}';
const HEADLINE_OPTIONS: &str = "StartSel=\u{2}, StopSel=\u{3}, MaxWords=35, MinWords=15";

/// Splits a ts_headline snippet at the match markers. Markers are dropped and
/// empty pieces skipped; an unpaired marker just switches matching on or off.
fn split_highlight(snippet: &str) -> Vec<HighlightSegment> {
    let mut segments = Vec::new();
    let mut current = String::new();
    let mut matched = false;

    for c in snippet.chars() {
        if c == MATCH_START || c == MATCH_END {
            if !current.is_empty() {
                segments.push(HighlightSegment { text: std::mem::take(&mut current), matched });
            }
            matched = c == MATCH_START;
        } else {
            current.push(c);
        }
    }
    if !current.is_empty() {
        segments.push(HighlightSegment { text: current, matched });
    }
    segments
}

impl From<SearchRow> for SearchResult {
    fn from(row: SearchRow) -> Self {
        let highlight = split_highlight(row.highlight.as_deref().unwrap_or(&row.text));
        SearchResult {
            book: row.book,
            chapter: row.chapter,
            verse: row.verse,
            text: row.text,
            highlight,
        }
    }
}

/// Adds security headers to every API response. The frontend sets its own headers
/// on pages, but Next.js passes proxied /api/* responses through unchanged.
async fn add_security_headers(mut response: axum::response::Response) -> axum::response::Response {
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    response
}

/// Answers 503 when a request takes longer than `limit`. Dropping the handler
/// future also drops any query it is waiting on, which returns its connection.
async fn timeout_requests(State(limit): State<Duration>, request: Request, next: Next) -> Response {
    let path = request.uri().path().to_owned();
    match tokio::time::timeout(limit, next.run(request)).await {
        Ok(response) => response,
        Err(_) => {
            eprintln!("Request to {path} timed out after {limit:?}");
            (StatusCode::SERVICE_UNAVAILABLE, "Request timed out").into_response()
        }
    }
}

fn app(state: AppState, request_timeout: Duration) -> Router {
    Router::new()
        .route("/api/compare", get(compare_verses))
        .route("/api/translations", get(get_translations))
        .route("/api/books", get(get_books))
        .route("/api/search", get(search_verses))
        .route("/api/health", get(health))
        .layer(axum::middleware::from_fn_with_state(request_timeout, timeout_requests))
        // Outermost, so timeout responses get the headers too.
        .layer(axum::middleware::map_response(add_security_headers))
        .with_state(state)
}

/// Word-level diff of two verse texts, returned as display tokens for each side.
/// Whitespace-only tokens are never marked as different, so only changed words
/// get highlighted.
fn diff_words(text_1: &str, text_2: &str) -> (Vec<DiffToken>, Vec<DiffToken>) {
    let diff = TextDiff::from_words(text_1, text_2);

    let mut text_1_tokens = Vec::new();
    let mut text_2_tokens = Vec::new();

    for change in diff.iter_all_changes() {
        let value = change.value();
        let token = DiffToken {
            text: value.to_string(),
            has_diff: change.tag() != ChangeTag::Equal && !value.trim().is_empty(),
        };

        match change.tag() {
            ChangeTag::Equal => {
                text_1_tokens.push(token.clone());
                text_2_tokens.push(token);
            }
            ChangeTag::Delete => text_1_tokens.push(token),
            ChangeTag::Insert => text_2_tokens.push(token),
        }
    }

    (text_1_tokens, text_2_tokens)
}

/// Diffs every text after the first against the first, the base. A base word is
/// marked when it differs from at least one other text. Texts that omit the
/// verse (empty) are left out of that, or they would mark the whole base and
/// hide the real differences; if all the others omit it, the base is all marked.
fn diff_against_base(texts: &[&str]) -> Vec<Vec<DiffToken>> {
    let Some((&base, others)) = texts.split_first() else {
        return Vec::new();
    };
    let all_omitted = others.iter().all(|t| t.is_empty());

    let mut base_tokens: Vec<DiffToken> = Vec::new();
    let mut result = vec![Vec::new()];

    for &other in others {
        let (base_side, other_side) = diff_words(base, other);
        result.push(other_side);

        if base_tokens.is_empty() {
            base_tokens = base_side.iter().map(|t| DiffToken { has_diff: false, ..t.clone() }).collect();
        }
        if !other.is_empty() || all_omitted {
            // The base is split into the same words whatever it's compared with,
            // so the marks line up token by token.
            for (token, compared) in base_tokens.iter_mut().zip(&base_side) {
                token.has_diff |= compared.has_diff;
            }
        }
    }

    result[0] = base_tokens;
    result
}

/// Logs the real error server-side and returns a generic 500, so database and
/// internal details are never exposed to clients.
fn internal_error(context: &str, e: impl std::fmt::Display) -> (StatusCode, &'static str) {
    eprintln!("{context}: {e}");
    (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
}


/// Reports whether the API can reach the database (#32). Used by the
/// container healthcheck and by uptime monitors, through the public site.
async fn health(State(state): State<AppState>) -> Response {
    let status = match sqlx::query_scalar::<_, i32>("SELECT 1").fetch_one(&state.db).await {
        Ok(_) => (StatusCode::OK, "ok"),
        Err(e) => {
            eprintln!("Health check failed: {e}");
            (StatusCode::SERVICE_UNAVAILABLE, "database unavailable")
        }
    };
    // Never cached anywhere, so a monitor always sees the current state.
    (status.0, [(header::CACHE_CONTROL, "no-store")], status.1).into_response()
}

/// How long `bible_api healthcheck` waits for the API before calling it unhealthy.
const HEALTHCHECK_TIMEOUT: Duration = Duration::from_secs(4);

/// Asks the API at `addr` for /api/health; true only for a 200 response.
/// Lets the container check itself without curl in the image.
async fn api_is_healthy(addr: &str) -> bool {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let check = async {
        let mut stream = tokio::net::TcpStream::connect(addr).await.ok()?;
        let request = "GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";
        stream.write_all(request.as_bytes()).await.ok()?;
        let mut status_line = [0u8; 12];
        stream.read_exact(&mut status_line).await.ok()?;
        Some(&status_line == b"HTTP/1.1 200")
    };
    matches!(tokio::time::timeout(HEALTHCHECK_TIMEOUT, check).await, Ok(Some(true)))
}

#[tokio::main]
async fn main() {
    dotenv().ok();

    let port = env::var("PORT").unwrap_or_else(|_| "8080".to_string());

    // `bible_api healthcheck`: the container's HEALTHCHECK command. Exits 0 if
    // the running API reports healthy, 1 otherwise.
    if env::args().nth(1).as_deref() == Some("healthcheck") {
        let healthy = api_is_healthy(&format!("127.0.0.1:{port}")).await;
        std::process::exit(if healthy { 0 } else { 1 });
    }

    let database_url = env::var("DATABASE_URL")
        .expect("DATABASE_URL must be set in the .envfile");

    let addr = format!("0.0.0.0:{}", port);
    println!("Connecting to the database...");

    let connect_options = PgConnectOptions::from_str(&database_url)
        .expect("DATABASE_URL is not a valid Postgres connection URL")
        .options([("statement_timeout", STATEMENT_TIMEOUT)]);

    let pool = PgPoolOptions::new()
        .max_connections(MAX_DB_CONNECTIONS)
        .acquire_timeout(POOL_ACQUIRE_TIMEOUT)
        .connect_with(connect_options)
        .await
        .expect("Failed to connect to database");

    // 2. Initialize the Moka Cache
    let query_cache = compare_cache(COMPARE_CACHE_BYTES);

    // 3. Bundle the pool and cache into our AppState
    let state = AppState {
        db: pool,
        cache: query_cache,
        search_slots: Arc::new(Semaphore::new(MAX_CONCURRENT_SEARCHES)),
    };

    let app = app(state, REQUEST_TIMEOUT);

    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    println!("Server running! Try fetching: {addr}/api/compare?book=Gen&chapter=1&t1=kjv&t2=web");
    axum::serve(listener, app).await.unwrap();
}

// 4. The highly optimized cache handler
async fn compare_verses(
    State(state): State<AppState>,
    Query(query_params): Query<CompareQuery>,
) -> impl IntoResponse {
    // Generate a unique key based on the query parameters
    let translations = query_params.translations();
    let cache_key = format!(
        "{}:{}:{}",
        query_params.book, query_params.chapter, translations.join(":")
    );

    // CHECK CACHE: If the JSON string exists, serve it immediately
    if let Some(cached_json) = state.cache.get(&cache_key).await {
        println!("Cache HIT: {}", cache_key);
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "application/json")],
            cached_json,
        ).into_response();
    }

    println!("Cache MISS: {} - Querying Database...", cache_key);

    // DATABASE QUERY
    let query_result = sqlx::query_as::<_, VerseRow>(
        r#"
        SELECT 
            verse,
            MAX(CASE WHEN translation_code = $3 THEN text END) AS text_1,
            MAX(CASE WHEN translation_code = $4 THEN text END) AS text_2,
            MAX(CASE WHEN translation_code = $5 THEN text END) AS text_3,
            MAX(CASE WHEN translation_code = $6 THEN text END) AS text_4
        FROM verses
        WHERE book = $1 AND chapter = $2 AND translation_code IN ($3, $4, $5, $6)
        GROUP BY verse
        ORDER BY verse ASC;
        "#
    )
    .bind(&query_params.book)
    .bind(query_params.chapter)
    .bind(translations[0])
    .bind(translations[1])
    // NULL when not requested, which matches no translation.
    .bind(translations.get(2).copied())
    .bind(translations.get(3).copied())
    .fetch_all(&state.db) // Note: using state.db now
    .await;

    // Handle potential database errors gracefully
    let verses = match query_result {
        Ok(v) => v,
        Err(e) => return internal_error("Database error in compare_verses", e).into_response(),
    };

    let mut diffed_verses = Vec::new();

    for v in verses {
        let columns = [&v.text_1, &v.text_2, &v.text_3, &v.text_4];
        let texts: Vec<&str> = columns[..translations.len()]
            .iter()
            .map(|text| text.as_deref().unwrap_or(""))
            .collect();

        diffed_verses.push(VerseDiffResponse {
            verse: v.verse,
            texts: diff_against_base(&texts),
        });
    }

    let json_string = match serde_json::to_string(&diffed_verses) {
        Ok(s) => s,
        Err(e) => return internal_error("Serialization error in compare_verses", e).into_response(),
    };

    // STORE IN CACHE
    // Only cache real chapters. An empty result means an invalid book, chapter
    // or translation, and caching those would let junk requests evict real entries.
    if !diffed_verses.is_empty() {
        state.cache.insert(cache_key, json_string.clone()).await;
    }

    // RETURN TO CLIENT
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        json_string,
    ).into_response()
}

// 5. Update the state extractors for the remaining routes
async fn get_translations(
    State(state): State<AppState>,
) -> Result<Json<Vec<TranslationResponse>>, (StatusCode, &'static str)> {
    let translations = sqlx::query_as::<_, TranslationResponse>(
        "SELECT code, name FROM translations ORDER BY name ASC"
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| internal_error("Database error in get_translations", e))?;

    Ok(Json(translations))
}

async fn get_books(
    State(state): State<AppState>,
) -> Result<Json<Vec<BookInfo>>, (StatusCode, &'static str)> {
    let books = sqlx::query_as::<_, BookInfo>(
        "SELECT book, COALESCE(MAX(chapter), 1)::INT AS chapter_count FROM verses GROUP BY book"
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| internal_error("Database error in get_books", e))?;

    Ok(Json(books))
}

async fn search_verses(
    State(state): State<AppState>, // Your Axum state containing the SQLx PgPool
    Query(params): Query<SearchQuery>,
) -> impl IntoResponse {
    // 1. Sanitize input
    let search_term = params.q.trim();
    if search_term.is_empty() {
        return (StatusCode::BAD_REQUEST, "Search query cannot be empty").into_response();
    }
    if search_term.chars().count() > MAX_SEARCH_QUERY_CHARS {
        return (StatusCode::BAD_REQUEST, "Search query is too long").into_response();
    }

    // Held until the search finishes. When every slot is taken, refuse at once
    // rather than queue, so searches can't take all the database connections.
    let Ok(_search_slot) = state.search_slots.try_acquire() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "1")],
            "Too many searches in progress, try again shortly",
        ).into_response();
    };

    let translation = params.t.unwrap_or_else(|| "kjv".to_string()).to_lowercase();

    // 2. Execute the Full-Text Search
    // plainto_tsquery ensures things like "the light" don't break the SQL syntax
    let query_result = sqlx::query_as::<_, SearchRow>(
        r#"
        SELECT 
            book, 
            chapter, 
            verse, 
            text,
            ts_headline('english', text, plainto_tsquery('english', $2), $3) as highlight
        FROM verses
        WHERE translation_code = $1 
          AND search_vector @@ plainto_tsquery('english', $2)
        ORDER BY book ASC, chapter ASC, verse ASC
        LIMIT 50
        "#
    )
    .bind(&translation)
    .bind(search_term)
    .bind(HEADLINE_OPTIONS)
    .fetch_all(&state.db)
    .await;

    // 3. Return the JSON payload
    match query_result {
        Ok(rows) => {
            let results: Vec<SearchResult> = rows.into_iter().map(SearchResult::from).collect();
            (StatusCode::OK, Json(results)).into_response()
        }
        Err(e) => {
            eprintln!("Database search error: {}", e);
            (StatusCode::INTERNAL_SERVER_ERROR, "Failed to execute search").into_response()
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn joined(tokens: &[DiffToken]) -> String {
        tokens.iter().map(|t| t.text.as_str()).collect()
    }

    fn changed(tokens: &[DiffToken]) -> Vec<&str> {
        tokens.iter().filter(|t| t.has_diff).map(|t| t.text.as_str()).collect()
    }

    #[test]
    fn whitespace_is_never_marked_as_a_difference() {
        let (a, b) = ("He went", "He quickly went away");
        // Make sure this example really has whitespace inside a changed region,
        // otherwise the assertion below would pass trivially.
        assert!(TextDiff::from_words(a, b)
            .iter_all_changes()
            .any(|c| c.tag() != ChangeTag::Equal && c.value().trim().is_empty()));

        let (t1, t2) = diff_words(a, b);
        assert!(t1.iter().chain(&t2).all(|t| !(t.has_diff && t.text.trim().is_empty())));
    }

    #[test]
    fn changed_words_are_marked_on_each_side() {
        let (t1, t2) = diff_words("And God said", "Then God spoke");
        assert_eq!(changed(&t1), vec!["And", "said"]);
        assert_eq!(changed(&t2), vec!["Then", "spoke"]);
    }

    #[test]
    fn tokens_rebuild_the_original_text() {
        let (a, b) = ("Let there be  light.", "Let there be light!");
        let (t1, t2) = diff_words(a, b);
        assert_eq!(joined(&t1), a);
        assert_eq!(joined(&t2), b);
    }

    #[test]
    fn identical_verses_have_no_differences() {
        let (t1, t2) = diff_words("Jesus wept.", "Jesus wept.");
        assert!(changed(&t1).is_empty() && changed(&t2).is_empty());
    }

    #[test]
    fn two_texts_diff_the_same_as_a_plain_word_diff() {
        let (a, b) = ("And God said", "Then God spoke");
        let texts = diff_against_base(&[a, b]);
        let (t1, t2) = diff_words(a, b);
        assert_eq!(texts.len(), 2);
        assert_eq!(changed(&texts[0]), changed(&t1));
        assert_eq!(changed(&texts[1]), changed(&t2));
    }

    #[test]
    fn each_text_is_diffed_against_the_base() {
        let all = ["And God said", "Then God said", "Then God spoke"];
        let texts = diff_against_base(&all);
        // The base collects the differences from every other text.
        assert_eq!(changed(&texts[0]), vec!["And", "said"]);
        assert_eq!(changed(&texts[1]), vec!["Then"]);
        assert_eq!(changed(&texts[2]), vec!["Then", "spoke"]);
        for (tokens, original) in texts.iter().zip(all) {
            assert_eq!(joined(tokens), original);
        }
    }

    #[test]
    fn an_omitted_verse_does_not_mark_the_whole_base() {
        for all in [["Jesus wept.", "", "Jesus cried."], ["Jesus wept.", "Jesus cried.", ""]] {
            let texts = diff_against_base(&all);
            assert_eq!(changed(&texts[0]), vec!["wept."]);
            assert_eq!(joined(&texts[0]), "Jesus wept.");
        }
        // Nothing else has the verse: all of it differs.
        assert_eq!(changed(&diff_against_base(&["Jesus wept.", "", ""])[0]), vec!["Jesus", "wept."]);
    }

    #[test]
    fn an_omitted_base_marks_the_other_texts() {
        let texts = diff_against_base(&["", "Jesus wept.", "Jesus cried."]);
        assert!(texts[0].is_empty());
        assert_eq!(changed(&texts[1]), vec!["Jesus", "wept."]);
        assert_eq!(changed(&texts[2]), vec!["Jesus", "cried."]);
    }

    #[test]
    fn optional_translations_keep_their_order_and_skip_empty_ones() {
        let query = |t3: Option<&str>, t4: Option<&str>| CompareQuery {
            book: "Gen".into(),
            chapter: 1,
            t1: "kjv".into(),
            t2: "web".into(),
            t3: t3.map(Into::into),
            t4: t4.map(Into::into),
        };
        assert_eq!(query(None, None).translations(), vec!["kjv", "web"]);
        assert_eq!(query(Some("asv"), Some("ylt")).translations(), vec!["kjv", "web", "asv", "ylt"]);
        assert_eq!(query(Some(""), Some("ylt")).translations(), vec!["kjv", "web", "ylt"]);
    }

    /// Serves `app` on a random local port and returns the raw response to `GET path`.
    async fn raw_get(app: Router, path: &str) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
        let request = format!("GET {path} HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n");
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        response.to_lowercase()
    }

    #[tokio::test]
    async fn health_reports_an_unreachable_database() {
        let response = raw_get(app(offline_state(1), REQUEST_TIMEOUT), "/api/health").await;
        assert!(response.starts_with("http/1.1 503"), "{response}");
        assert!(response.contains("cache-control: no-store"), "{response}");
    }

    /// Serves `app` on a random local port and returns its address.
    async fn serve(app: Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        addr
    }

    #[tokio::test]
    async fn healthcheck_passes_only_on_200() {
        let healthy = serve(Router::new().route("/api/health", get(|| async { "ok" }))).await;
        assert!(api_is_healthy(&healthy).await);

        let unhealthy = serve(app(offline_state(1), REQUEST_TIMEOUT)).await;
        assert!(!api_is_healthy(&unhealthy).await);

        // Nothing listening.
        assert!(!api_is_healthy("127.0.0.1:1").await);
    }

    /// State whose pool never connects, for requests that must not reach the database.
    fn offline_state(search_slots: usize) -> AppState {
        AppState {
            db: PgPoolOptions::new()
                .acquire_timeout(Duration::from_millis(100))
                .connect_lazy("postgres://nobody@127.0.0.1:1/none")
                .unwrap(),
            cache: Cache::new(1),
            search_slots: Arc::new(Semaphore::new(search_slots)),
        }
    }

    fn segment(text: &str, matched: bool) -> HighlightSegment {
        HighlightSegment { text: text.to_string(), matched }
    }

    #[tokio::test]
    async fn compare_cache_stays_within_its_byte_budget() {
        let budget = 10_000;
        let cache = compare_cache(budget);

        // 100 entries of ~1 KB each: by count they'd all fit, by size only ~10 do.
        for i in 0..100 {
            cache.insert(format!("Ps:{i}:kjv:web"), "x".repeat(1_000)).await;
        }
        cache.run_pending_tasks().await;

        assert!(cache.weighted_size() <= budget, "{} bytes cached", cache.weighted_size());
        assert!(cache.entry_count() < 100);
        assert!(cache.entry_count() > 0);
    }

    #[test]
    fn highlight_is_split_at_match_markers() {
        assert_eq!(
            split_highlight("Let there be \u{2}light\u{3}: and there was \u{2}light\u{3}"),
            vec![
                segment("Let there be ", false),
                segment("light", true),
                segment(": and there was ", false),
                segment("light", true),
            ]
        );
    }

    #[test]
    fn html_in_a_snippet_stays_plain_text() {
        let html = "<img src=x onerror=alert(1)> & <b>";
        assert_eq!(split_highlight(html), vec![segment(html, false)]);
    }

    #[test]
    fn missing_headline_falls_back_to_the_verse_text() {
        let row = SearchRow {
            book: "Gen".into(),
            chapter: 1,
            verse: 3,
            text: "And God said".into(),
            highlight: None,
        };
        assert_eq!(SearchResult::from(row).highlight, vec![segment("And God said", false)]);
    }

    #[test]
    fn unpaired_markers_do_not_lose_text() {
        assert_eq!(
            split_highlight("a \u{2}b"),
            vec![segment("a ", false), segment("b", true)]
        );
        assert_eq!(split_highlight("\u{3}\u{2}\u{3}"), vec![]);
    }

    #[tokio::test]
    async fn overlong_search_query_is_rejected() {
        let app = app(offline_state(1), REQUEST_TIMEOUT);
        let longest = "a".repeat(MAX_SEARCH_QUERY_CHARS);
        let too_long = "a".repeat(MAX_SEARCH_QUERY_CHARS + 1);

        let response = raw_get(app.clone(), &format!("/api/search?q={too_long}")).await;
        assert!(response.starts_with("http/1.1 400"), "{response}");

        // At the limit the query is accepted and goes on to the (offline) database.
        let response = raw_get(app, &format!("/api/search?q={longest}")).await;
        assert!(!response.starts_with("http/1.1 400"), "{response}");
    }

    #[tokio::test]
    async fn search_is_refused_when_all_slots_are_busy() {
        let state = offline_state(1);
        let _busy = state.search_slots.clone().try_acquire_owned().unwrap();

        let response = raw_get(app(state, REQUEST_TIMEOUT), "/api/search?q=light").await;
        assert!(response.starts_with("http/1.1 503"), "{response}");
        assert!(response.contains("retry-after: 1"), "{response}");
    }

    #[tokio::test]
    async fn slow_requests_time_out() {
        let app = Router::new()
            .route("/slow", get(|| async {
                tokio::time::sleep(Duration::from_secs(30)).await;
                "done"
            }))
            .layer(axum::middleware::from_fn_with_state(
                Duration::from_millis(50),
                timeout_requests,
            ));

        let response = raw_get(app, "/slow").await;
        assert!(response.starts_with("http/1.1 503"), "{response}");
    }

    #[tokio::test]
    async fn responses_get_nosniff_header() {
        let app = Router::new()
            .route("/ok", get(|| async { Json(vec![1, 2, 3]) }))
            .route("/err", get(|| async { internal_error("test", "boom").into_response() }))
            .layer(axum::middleware::map_response(add_security_headers));

        for path in ["/ok", "/err", "/missing"] {
            let response = raw_get(app.clone(), path).await;
            assert!(
                response.contains("x-content-type-options: nosniff"),
                "{path} is missing nosniff:\n{response}"
            );
        }
    }
}
