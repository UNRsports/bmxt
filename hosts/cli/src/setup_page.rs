//! EN: Static `/setup` page served by the door during `bmxt setup` (todo §33, option A).
//!     The page holds no secrets and runs no token logic: the extension's static content script
//!     reads the fragment token, talks to the background, and only toggles `data-*` state +
//!     writes the SAS via `textContent`. All visible text is rendered here (EN + JA, escaped).
//! JA: `bmxt setup` 中に door が配信する静的 `/setup` ページ（todo §33、A 案）。
//!     ページは秘密を持たず券の処理もしない。拡張の静的コンテンツスクリプトがフラグメントの券を読み、
//!     background と通信し、`data-*` 状態の切り替えと SAS の `textContent` 書き込みだけを行う。
//!     表示文言はすべてここで描画する（EN + JA、エスケープ済み）。

use crate::msgs::{cli_locale, t_cli};

pub const SETUP_PAGE_CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self'; \
img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const CHROME_STORE_URL: &str =
    "https://chromewebstore.google.com/detail/bmxtdemobrowser-manipulat/ljadfdncbodcdkmhfneeopomipanafil";
const FIREFOX_STORE_URL: &str = "https://addons.mozilla.org/firefox/addon/bmxt/";

pub const SETUP_PAGE_JS: &str = r#""use strict";
(function () {
  var DETECT_TIMEOUT_MS = 4000;
  var root = document.documentElement;
  window.setTimeout(function () {
    if (root.getAttribute("data-bmxt-ext") === null) {
      root.setAttribute("data-bmxt-setup-state", "missing");
    }
  }, DETECT_TIMEOUT_MS);
})();
"#;

pub const SETUP_PAGE_CSS: &str = r#"body { font-family: system-ui, sans-serif; max-width: 38rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
h1 { font-size: 1.4rem; }
.note { color: #555; font-size: 0.9rem; }
.sas { font-family: ui-monospace, monospace; font-size: 2.4rem; letter-spacing: 0.3em; margin: 1rem 0; }
button { font-size: 1rem; padding: 0.5rem 1rem; cursor: pointer; }
[data-bmxt-section], [data-bmxt-error] { display: none; }
html:not([data-bmxt-setup-state]) [data-bmxt-section="detecting"],
html[data-bmxt-setup-state="detecting"] [data-bmxt-section="detecting"],
html[data-bmxt-setup-state="missing"] [data-bmxt-section="missing"],
html[data-bmxt-setup-state="claiming"] [data-bmxt-section="claiming"],
html[data-bmxt-setup-state="sas"] [data-bmxt-section="sas"],
html[data-bmxt-setup-state="joined"] [data-bmxt-section="joined"],
html[data-bmxt-setup-state="opened"] [data-bmxt-section="opened"],
html[data-bmxt-setup-state="error"] [data-bmxt-section="error"] { display: block; }
html[data-bmxt-setup-error="expired"] [data-bmxt-error="expired"],
html[data-bmxt-setup-error="rejected"] [data-bmxt-error="rejected"],
html[data-bmxt-setup-error="conflict"] [data-bmxt-error="conflict"],
html[data-bmxt-setup-error="forbidden"] [data-bmxt-error="forbidden"],
html[data-bmxt-setup-error="unavailable"] [data-bmxt-error="unavailable"],
html[data-bmxt-setup-error="network"] [data-bmxt-error="network"],
html[data-bmxt-setup-error="join_failed"] [data-bmxt-error="join_failed"],
html[data-bmxt-setup-error="invalid"] [data-bmxt-error="invalid"],
html[data-bmxt-setup-error="busy"] [data-bmxt-error="busy"],
html[data-bmxt-setup-error="vault_locked"] [data-bmxt-error="vault_locked"],
html[data-bmxt-setup-error="key_generation"] [data-bmxt-error="key_generation"] { display: block; }
"#;

/** EN: Minimal HTML text escaping for server-rendered strings. */
pub fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            other => out.push(other),
        }
    }
    out
}

fn tx(key: &str) -> String {
    escape_html(&t_cli(key, &[]))
}

fn error_line(code: &str, key: &str) -> String {
    format!("<p data-bmxt-error=\"{code}\">{}</p>\n", tx(key))
}

/**
 * EN: Render the page in the CLI's locale. No dynamic user data is embedded.
 * JA: CLI の locale でページを描画する。利用者由来の動的データは埋め込まない。
 */
pub fn render_setup_page() -> String {
    let lang = if cli_locale() == "ja" { "ja" } else { "en" };
    let mut errors = String::new();
    for (code, key) in [
        ("expired", "cmd.cli.setup.page.errExpired"),
        ("rejected", "cmd.cli.setup.page.errRejected"),
        ("conflict", "cmd.cli.setup.page.errConflict"),
        ("forbidden", "cmd.cli.setup.page.errForbidden"),
        ("unavailable", "cmd.cli.setup.page.errUnavailable"),
        ("network", "cmd.cli.setup.page.errNetwork"),
        ("join_failed", "cmd.cli.setup.page.errJoinFailed"),
        ("invalid", "cmd.cli.setup.page.errInvalid"),
        ("busy", "cmd.cli.setup.page.errBusy"),
        ("vault_locked", "cmd.cli.setup.page.errVaultLocked"),
        ("key_generation", "cmd.cli.setup.page.errKeyGeneration"),
    ] {
        errors.push_str(&error_line(code, key));
    }
    format!(
        r#"<!DOCTYPE html>
<html lang="{lang}">
<head>
<meta charset="utf-8"/>
<meta name="referrer" content="no-referrer"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>{title}</title>
<link rel="stylesheet" href="/setup/app.css"/>
<script src="/setup/app.js" defer></script>
</head>
<body>
<h1>{title}</h1>
<section data-bmxt-section="detecting"><p>{detecting}</p></section>
<section data-bmxt-section="missing">
<p>{missing}</p>
<ul>
<li><a href="{chrome}" rel="noopener noreferrer" target="_blank">{store_chrome}</a></li>
<li><a href="{firefox}" rel="noopener noreferrer" target="_blank">{store_firefox}</a></li>
</ul>
<p class="note">{missing_firefox}</p>
<p class="note">{missing_copy}</p>
</section>
<section data-bmxt-section="claiming"><p>{claiming}</p></section>
<section data-bmxt-section="sas">
<p>{sas_lead}</p>
<p class="sas" id="bmxt-setup-sas-code"></p>
<p class="note">{sas_note}</p>
</section>
<section data-bmxt-section="joined">
<p>{joined}</p>
<p><button type="button" id="bmxt-setup-open-prompt">{open_prompt}</button></p>
<p class="note">{joined_note}</p>
</section>
<section data-bmxt-section="opened"><p>{opened}</p></section>
<section data-bmxt-section="error">
<p>{error_lead}</p>
{errors}<p class="note">{error_retry}</p>
</section>
<p class="note">{footer}</p>
</body>
</html>
"#,
        lang = lang,
        title = tx("cmd.cli.setup.page.title"),
        detecting = tx("cmd.cli.setup.page.detecting"),
        missing = tx("cmd.cli.setup.page.missing"),
        chrome = CHROME_STORE_URL,
        firefox = FIREFOX_STORE_URL,
        store_chrome = tx("cmd.cli.setup.page.storeChrome"),
        store_firefox = tx("cmd.cli.setup.page.storeFirefox"),
        missing_firefox = tx("cmd.cli.setup.page.missingFirefox"),
        missing_copy = tx("cmd.cli.setup.page.missingCopy"),
        claiming = tx("cmd.cli.setup.page.claiming"),
        sas_lead = tx("cmd.cli.setup.page.sasLead"),
        sas_note = tx("cmd.cli.setup.page.sasNote"),
        joined = tx("cmd.cli.setup.page.joined"),
        open_prompt = tx("cmd.cli.setup.page.openPrompt"),
        joined_note = tx("cmd.cli.setup.page.joinedNote"),
        opened = tx("cmd.cli.setup.page.opened"),
        error_lead = tx("cmd.cli.setup.page.errorLead"),
        errors = errors,
        error_retry = tx("cmd.cli.setup.page.errorRetry"),
        footer = tx("cmd.cli.setup.page.footer"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_html_neutralizes_markup() {
        assert_eq!(
            escape_html(r#"<a href="x">'&'</a>"#),
            "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;"
        );
    }

    #[test]
    fn page_has_no_inline_script_and_all_sections() {
        let html = render_setup_page();
        assert!(html.contains(r#"<script src="/setup/app.js" defer></script>"#));
        assert_eq!(html.matches("<script").count(), 1);
        for section in [
            "detecting",
            "missing",
            "claiming",
            "sas",
            "joined",
            "opened",
            "error",
        ] {
            assert!(html.contains(&format!("data-bmxt-section=\"{section}\"")));
        }
        assert!(html.contains("id=\"bmxt-setup-sas-code\""));
        assert!(html.contains("id=\"bmxt-setup-open-prompt\""));
        assert!(
            !html.contains("cmd.cli.setup.page."),
            "all i18n keys resolved"
        );
    }
}
