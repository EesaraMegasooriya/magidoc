package com.magidoc.share;

import com.fasterxml.jackson.databind.JsonNode;
import com.magidoc.collection.ApiRequest;
import com.magidoc.collection.ApiRequestRepository;
import com.magidoc.common.JsonSupport;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Mock server for shared collections: {@code ANY /api/public/mock/{token}/<path>} answers with a saved example of the
 * request whose method and path match. Read-only — it never changes data and works only while the share link is active.
 * Pick an example with the {@code X-Mock-Example} (name) or {@code X-Mock-Status} (status code) request header.
 */
@RestController
@RequiredArgsConstructor
public class MockServerController {

    static final String PREFIX = "/api/public/mock/";
    /** A path segment that matches anything: :id, {id} or {{id}}. */
    private static final Pattern PARAM = Pattern.compile("^(:[^/]+|\\{[^/{}]+}|\\{\\{[^/{}]+}})$");
    private static final Pattern LEADING_VAR = Pattern.compile("^\\{\\{[^}]+}}");
    private static final Pattern SCHEME_HOST = Pattern.compile("^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*");

    private final ShareLinkRepository shares;
    private final ApiRequestRepository requests;
    private final JsonSupport json;

    record Route(ApiRequest request, int literalSegments) {
    }

    @RequestMapping(PREFIX + "**")
    @Transactional(readOnly = true)
    public ResponseEntity<String> mock(HttpServletRequest http) {
        String rest = http.getRequestURI().substring(PREFIX.length());
        int slash = rest.indexOf('/');
        String token = slash < 0 ? rest : rest.substring(0, slash);
        String path = slash < 0 ? "/" : rest.substring(slash);

        ShareLink link = shares.findByToken(token).filter(ShareLink::isActive).orElse(null);
        if (link == null) return problem(404, "This mock server doesn't exist or its share link was turned off.");

        String method = http.getMethod().toUpperCase(Locale.ROOT);
        Route best = null;
        for (ApiRequest r : requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(link.getCollectionId())) {
            if (!r.getMethod().equalsIgnoreCase(method)) continue;
            int score = match(pathOf(r.getUrl()), path);
            if (score >= 0 && (best == null || score > best.literalSegments())) best = new Route(r, score);
        }
        if (best == null) return problem(404, "No request in this collection matches " + method + " " + path + ".");

        JsonNode example = pickExample(json.readArray(best.request().getExamples()), http);
        if (example == null) {
            return problem(501, "\"" + best.request().getName() + "\" has no saved examples yet. Send it and use “Save as example”.");
        }
        int status = example.path("status").asInt(200);
        if (status < 100 || status > 599) status = 200;
        String body = example.path("body").asText("");
        String contentType = example.path("contentType").asText("");
        if (contentType.isBlank()) contentType = looksLikeJson(body) ? MediaType.APPLICATION_JSON_VALUE : MediaType.TEXT_PLAIN_VALUE;
        return ResponseEntity.status(status)
                .headers(safetyHeaders())
                .header(HttpHeaders.CONTENT_TYPE, contentType)
                .header("X-MagiDoc-Mock-Example", headerSafe(example.path("name").asText("")))
                .body(body);
    }

    /** The path part of a saved request URL: drops a leading {{baseUrl}} or scheme://host, the query and fragment. */
    static String pathOf(String url) {
        String u = url == null ? "" : url.trim();
        u = LEADING_VAR.matcher(u).replaceFirst("");
        u = SCHEME_HOST.matcher(u).replaceFirst("");
        int cut = indexOfAny(u, '?', '#');
        if (cut >= 0) u = u.substring(0, cut);
        return u.startsWith("/") ? u : "/" + u;
    }

    /** -1 if the template doesn't match the path, otherwise how many segments matched literally (higher = more specific). */
    static int match(String template, String path) {
        List<String> t = segments(template);
        List<String> p = segments(path);
        if (t.size() != p.size()) return -1;
        int literal = 0;
        for (int i = 0; i < t.size(); i++) {
            String seg = t.get(i);
            if (PARAM.matcher(seg).matches()) continue;
            if (!seg.equals(p.get(i))) return -1;
            literal++;
        }
        return literal;
    }

    private static List<String> segments(String path) {
        List<String> out = new ArrayList<>();
        for (String s : path.split("/")) if (!s.isEmpty()) out.add(s);
        return out;
    }

    private static JsonNode pickExample(JsonNode examples, HttpServletRequest http) {
        if (examples == null || !examples.isArray() || examples.isEmpty()) return null;
        String name = http.getHeader("X-Mock-Example");
        String status = http.getHeader("X-Mock-Status");
        for (JsonNode e : examples) {
            if (name != null && e.path("name").asText("").equalsIgnoreCase(name.trim())) return e;
            if (status != null && String.valueOf(e.path("status").asInt()).equals(status.trim())) return e;
        }
        return examples.get(0);
    }

    private ResponseEntity<String> problem(int status, String detail) {
        String body = json.object().put("status", status).put("title", "Mock server").put("detail", detail).toString();
        return ResponseEntity.status(status).headers(safetyHeaders())
                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_PROBLEM_JSON_VALUE).body(body);
    }

    /** Example bodies are user content served from the app's own origin: never let them run as a page. */
    private static HttpHeaders safetyHeaders() {
        HttpHeaders h = new HttpHeaders();
        h.set("Content-Security-Policy", "sandbox; default-src 'none'");
        h.set("X-Content-Type-Options", "nosniff");
        h.set("Cache-Control", "no-store");
        h.set("X-MagiDoc-Mock", "true");
        return h;
    }

    private static boolean looksLikeJson(String body) {
        String b = body.trim();
        return b.startsWith("{") || b.startsWith("[");
    }

    private static String headerSafe(String s) {
        return s.replaceAll("[^\\x20-\\x7E]", "?");
    }

    private static int indexOfAny(String s, char a, char b) {
        int i = s.indexOf(a);
        int j = s.indexOf(b);
        return i < 0 ? j : j < 0 ? i : Math.min(i, j);
    }
}
