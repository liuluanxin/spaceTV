use reqwest::header::{HeaderMap, HeaderValue, USER_AGENT, CONTENT_TYPE, REFERER};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use once_cell::sync::Lazy; // For lazy static initialization
use base64::{engine::general_purpose::STANDARD, Engine as _};

#[derive(Serialize, Deserialize, Debug)]
pub struct HttpRequestOptions {
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<serde_json::Value>,
    timeout_secs: Option<u64>,
    response_as_text: Option<bool>, // New field
}

#[derive(Serialize, Deserialize, Debug)]
pub struct HttpResponse {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct HttpError {
    error: String,
    details: Option<String>,
}

const MAX_HTTP_BODY_BYTES: usize = 8 * 1024 * 1024;

static HOST_CHECK_CACHE: Lazy<std::sync::Mutex<HashMap<String, (bool, std::time::Instant)>>> =
    Lazy::new(|| std::sync::Mutex::new(HashMap::new()));

// 异步解析域名并短暂缓存结果，避免阻塞请求线程
async fn check_resolved_host(url: &reqwest::Url) -> Result<(), HttpError> {
    let host = match url.host_str() {
        Some(host) => host.to_ascii_lowercase(),
        None => return Ok(()),
    };
    if host.trim_start_matches('[').trim_end_matches(']').parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    let cached = HOST_CHECK_CACHE
        .lock()
        .ok()
        .and_then(|cache| cache.get(&host).copied())
        .filter(|(_, at)| at.elapsed() < Duration::from_secs(60))
        .map(|(blocked, _)| blocked);
    let blocked = match cached {
        Some(blocked) => blocked,
        None => {
            let lookup = tokio::time::timeout(Duration::from_secs(8), tokio::net::lookup_host((host.clone(), 0))).await;
            match lookup {
                Ok(Ok(mut addrs)) => {
                    let blocked = addrs.any(|addr| is_blocked_ip(addr.ip()));
                    if let Ok(mut cache) = HOST_CHECK_CACHE.lock() {
                        if cache.len() > 256 {
                            cache.clear();
                        }
                        cache.insert(host, (blocked, std::time::Instant::now()));
                    }
                    blocked
                }
                _ => false,
            }
        }
    };
    if blocked {
        return Err(HttpError {
            error: "Private or local addresses are not allowed".to_string(),
            details: None,
        });
    }
    Ok(())
}

fn build_http_client(timeout_secs: u64) -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                attempt.error("Too many redirects")
            } else if check_url(attempt.url()).is_err() {
                attempt.error("Redirected to a blocked address")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .expect("failed to build HTTP client")
}

static APP_HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| build_http_client(20));

fn check_url(parsed: &reqwest::Url) -> Result<(), HttpError> {
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(HttpError {
            error: "Only HTTP(S) URLs are supported".to_string(),
            details: None,
        });
    }
    if let Some(host) = parsed.host_str() {
        let host_lower = host.trim_end_matches('.').to_ascii_lowercase();
        if host_lower == "localhost" || host_lower.ends_with(".localhost") {
            return Err(HttpError {
                error: "Local addresses are not allowed".to_string(),
                details: None,
            });
        }
        let literal = host.trim_start_matches('[').trim_end_matches(']');
        if let Ok(ip) = literal.parse::<std::net::IpAddr>() {
            if is_blocked_ip(ip) {
                return Err(HttpError {
                    error: "Private or local addresses are not allowed".to_string(),
                    details: None,
                });
            }
        }
    }
    Ok(())
}

fn is_blocked_request_url(url: &str) -> Result<reqwest::Url, HttpError> {
    let parsed = reqwest::Url::parse(url).map_err(|e| HttpError {
        error: "Invalid URL".to_string(),
        details: Some(e.to_string()),
    })?;
    check_url(&parsed)?;
    Ok(parsed)
}

fn is_blocked_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback() || v4.is_private() || v4.is_unspecified() || v4.is_link_local() || v4.is_broadcast()
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_blocked_ip(std::net::IpAddr::V4(v4));
            }
            v6.is_loopback() || v6.is_unspecified() || v6.is_unique_local() || v6.is_unicast_link_local()
        }
    }
}

async fn read_limited_body(mut response: reqwest::Response, limit: usize, too_large: &str) -> Result<Vec<u8>, HttpError> {
    let too_large_error = || HttpError { error: too_large.to_string(), details: None };
    if response.content_length().map_or(false, |len| len > limit as u64) {
        return Err(too_large_error());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| HttpError {
        error: "Failed to read response body".to_string(),
        details: Some(e.to_string()),
    })? {
        if body.len() + chunk.len() > limit {
            return Err(too_large_error());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[tauri::command]
async fn make_http_request(options: HttpRequestOptions) -> Result<HttpResponse, HttpError> { // Removed pub
    log::debug!("[Rust] make_http_request called with URL: {}, Method: {:?}, Timeout: {:?}", 
        options.url, 
        options.method, 
        options.timeout_secs
    );

    let parsed_url = is_blocked_request_url(&options.url)?;
    check_resolved_host(&parsed_url).await?;
    let timeout_duration = std::time::Duration::from_secs(options.timeout_secs.unwrap_or(20));
    let client = APP_HTTP_CLIENT.clone();

    let method_str = options.method.unwrap_or_else(|| "GET".to_string());
    let method_for_reqwest = match method_str.to_uppercase().as_str() {
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        "PATCH" => reqwest::Method::PATCH,
        _ => reqwest::Method::GET,
    };

    let mut request_builder = client.request(method_for_reqwest.clone(), parsed_url).timeout(timeout_duration);

    let mut req_headers = HeaderMap::new();
    req_headers.insert(USER_AGENT, HeaderValue::from_static("SpaceTV-TauriApp/1.3.4"));

    if let Some(h) = options.headers {
        for (key, value) in h {
            if let Ok(header_name) = reqwest::header::HeaderName::from_bytes(key.as_bytes()) {
                if let Ok(header_value) = HeaderValue::from_str(&value) {
                    req_headers.insert(header_name, header_value);
                } else {
                    eprintln!("Invalid header value for {}: {}", key, value);
                }
            } else {
                 eprintln!("Invalid header name: {}", key);
            }
        }
    }
    request_builder = request_builder.headers(req_headers.clone());

    if let Some(body_value) = options.body {
        let content_type_is_json = req_headers
            .get(CONTENT_TYPE)
            .map_or(false, |ct| ct.to_str().unwrap_or("").contains("application/json"));

        if method_str.eq_ignore_ascii_case("POST") || method_str.eq_ignore_ascii_case("PUT") || method_str.eq_ignore_ascii_case("PATCH") { // Removed unnecessary parentheses
            if content_type_is_json {
                 request_builder = request_builder.json(&body_value);
            } else if let Some(body_str) = body_value.as_str() {
                 request_builder = request_builder.body(body_str.to_string());
            } else {
                 request_builder = request_builder.body(body_value.to_string());
            }
        }
    }
    
    match request_builder.send().await {
        Ok(response) => {
            check_resolved_host(response.url()).await?;
            let status = response.status().as_u16();
            let mut resp_headers = HashMap::new();
            for (key, value) in response.headers().iter() {
                if let Ok(val_str) = value.to_str() {
                    resp_headers.insert(key.as_str().to_string(), val_str.to_string());
                }
            }
            
            let bytes = read_limited_body(response, MAX_HTTP_BODY_BYTES, "Response body is too large").await?;
            Ok(HttpResponse {
                status,
                headers: resp_headers,
                body: String::from_utf8_lossy(&bytes).into_owned(),
            })
        }
        Err(e) => {
            log::error!("[Rust] make_http_request failed for URL: {}. Error: {}", options.url, e);
            let error_details = e.to_string();
            let error_type = if e.is_timeout() { "Request timed out".to_string() }
                else if e.is_connect() { "Connection error".to_string() }
                else if e.is_builder() { "Request builder error".to_string() }
                else if e.is_redirect() { "Redirect policy error".to_string() }
                else if e.is_status() { format!("HTTP status error: {}", e.status().map_or_else(|| "Unknown".to_string(), |s| s.as_u16().to_string())) }
                else if e.is_body() { "Response body error".to_string() }
                else if e.is_decode() { "Response decoding error".to_string() }
                else { "HTTP request failed".to_string() };
            Err(HttpError { error: error_type, details: Some(error_details) })
        }
    }
}

static IMAGE_HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| build_http_client(15));

#[derive(Serialize, Deserialize, Debug)]
pub struct ImageResponse {
    content_type: String,
    base64: String,
}

fn image_referer_for_url(url: &str) -> &'static str {
    if url.contains("doubanio.com") || url.contains("douban.com") {
        "https://movie.douban.com/"
    } else {
        ""
    }
}

#[tauri::command]
fn set_playback_orientation(
    window: tauri::WebviewWindow,
    landscape: bool,
    portrait: Option<bool>,
) -> Result<(), String> {
    let portrait = !landscape && portrait.unwrap_or(false);
    #[cfg(target_os = "android")]
    {
        window
            .with_webview(move |webview| {
                webview.jni_handle().exec(move |env, activity, _webview| {
                    let called = if portrait {
                        env.call_method(activity, "setPlaybackPortrait", "()V", &[])
                    } else {
                        env.call_method(
                            activity,
                            "setPlaybackLandscape",
                            "(Z)V",
                            &[jni::objects::JValue::Bool(landscape as u8)],
                        )
                    };
                    if called.is_err() {
                        let _ = env.exception_clear();
                        let orientation = if landscape {
                            6
                        } else if portrait {
                            1
                        } else {
                            -1
                        };
                        if env
                            .call_method(
                                activity,
                                "setRequestedOrientation",
                                "(I)V",
                                &[jni::objects::JValue::Int(orientation)],
                            )
                            .is_err()
                        {
                            let _ = env.exception_clear();
                        }
                    }
                });
            })
            .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (window, landscape, portrait);
    }

    Ok(())
}

#[tauri::command]
async fn fetch_image(url: String) -> Result<ImageResponse, HttpError> {
    let parsed = is_blocked_request_url(&url)?;
    check_resolved_host(&parsed).await?;

    let mut request = IMAGE_HTTP_CLIENT
        .get(parsed)
        .header(USER_AGENT, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36")
        .header(reqwest::header::ACCEPT, "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");

    let referer = image_referer_for_url(&url);
    if !referer.is_empty() {
        request = request.header(REFERER, referer);
    }

    let response = request.send().await.map_err(|e| HttpError {
        error: "Failed to fetch image".to_string(),
        details: Some(e.to_string()),
    })?;

    check_resolved_host(response.url()).await?;
    let status = response.status();
    if !status.is_success() {
        return Err(HttpError {
            error: format!("Image request failed with status: {}", status.as_u16()),
            details: None,
        });
    }

    let mut content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("image/jpeg")
        .split(';')
        .next()
        .unwrap_or("image/jpeg")
        .trim()
        .to_string();

    if content_type.starts_with("text/") {
        return Err(HttpError {
            error: format!("URL did not return an image: {}", content_type),
            details: None,
        });
    }

    let bytes = read_limited_body(response, 5 * 1024 * 1024, "Image is too large").await?;

    if !content_type.starts_with("image/") {
        let sniffed = if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            "image/jpeg"
        } else if bytes.starts_with(b"\x89PNG") {
            "image/png"
        } else if bytes.starts_with(b"GIF8") {
            "image/gif"
        } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
            "image/webp"
        } else {
            return Err(HttpError {
                error: format!("URL did not return an image: {}", content_type),
                details: None,
            });
        };
        content_type = sniffed.to_string();
    }

    Ok(ImageResponse {
        content_type,
        base64: STANDARD.encode(bytes),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            make_http_request,
            fetch_image,
            set_playback_orientation
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
