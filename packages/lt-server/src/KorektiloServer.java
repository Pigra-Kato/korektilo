import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.Executors;
import org.languagetool.JLanguageTool;
import org.languagetool.language.Esperanto;
import org.languagetool.rules.RuleMatch;

/**
 * Lightweight, Esperanto-only local HTTP server for Korektilo.
 * Binds strictly to 127.0.0.1:8010 and exposes /v2/languages and /v2/check
 * without requiring any non-Esperanto language modules.
 */
public final class KorektiloServer {
  private static final ThreadLocal<JLanguageTool> LT =
      ThreadLocal.withInitial(() -> new JLanguageTool(new Esperanto()));

  public static void main(String[] args) throws Exception {
    int port = 8010;
    for (int i = 0; i < args.length - 1; i++) {
      if ("--port".equals(args[i])) {
        port = Integer.parseInt(args[i + 1]);
      }
    }

    // Warm up Esperanto rules once before binding so the first user request is instant
    LT.get().check("Saluton!");

    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
    server.setExecutor(Executors.newFixedThreadPool(4));
    server.createContext("/v2/languages", KorektiloServer::handleLanguages);
    server.createContext("/v2/check", KorektiloServer::handleCheck);
    server.start();
    System.out.println("KorektiloServer listening on http://127.0.0.1:" + port);
  }

  private static void addCors(Headers headers) {
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Accept");
    headers.set("Content-Type", "application/json; charset=UTF-8");
  }

  private static void sendJson(HttpExchange ex, int status, String json) throws IOException {
    addCors(ex.getResponseHeaders());
    byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
    ex.sendResponseHeaders(status, bytes.length);
    try (OutputStream os = ex.getResponseBody()) {
      os.write(bytes);
    }
  }

  private static void handleLanguages(HttpExchange ex) throws IOException {
    if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
      addCors(ex.getResponseHeaders());
      ex.sendResponseHeaders(204, -1);
      ex.close();
      return;
    }
    sendJson(ex, 200, "[{\"name\":\"Esperanto\",\"code\":\"eo\",\"longCode\":\"eo\"}]");
  }

  private static void handleCheck(HttpExchange ex) throws IOException {
    if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
      addCors(ex.getResponseHeaders());
      ex.sendResponseHeaders(204, -1);
      ex.close();
      return;
    }
    if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
      sendJson(ex, 405, "{\"error\":\"Method not allowed\"}");
      return;
    }

    String body;
    try (InputStream is = ex.getRequestBody()) {
      body = new String(is.readAllBytes(), StandardCharsets.UTF_8);
    }

    String text = extractFormParam(body, "text");
    if (text == null || text.isEmpty()) {
      sendJson(ex, 200, "{\"matches\":[]}");
      return;
    }
    if (text.length() > 50000) {
      text = text.substring(0, 50000);
    }

    try {
      List<RuleMatch> matches = LT.get().check(text);
      StringBuilder sb = new StringBuilder(256);
      sb.append("{\"matches\":[");
      for (int i = 0; i < matches.size(); i++) {
        if (i > 0) sb.append(',');
        RuleMatch m = matches.get(i);
        int offset = m.getFromPos();
        int length = Math.max(0, m.getToPos() - m.getFromPos());
        String msg = stripTags(m.getMessage());
        String shortMsg = stripTags(m.getShortMessage());
        String ruleId = m.getRule() != null ? m.getRule().getId() : "EO_RULE";
        String ruleDesc = m.getRule() != null ? m.getRule().getDescription() : "";
        String issueType =
            m.getRule() != null && m.getRule().getLocQualityIssueType() != null
                ? m.getRule().getLocQualityIssueType().toString()
                : "grammar";
        String catId =
            m.getRule() != null && m.getRule().getCategory() != null && m.getRule().getCategory().getId() != null
                ? m.getRule().getCategory().getId().toString()
                : "GRAMMAR";
        String catName =
            m.getRule() != null && m.getRule().getCategory() != null
                ? m.getRule().getCategory().getName()
                : "Gramatiko";

        sb.append('{');
        sb.append("\"message\":").append(jsonStr(msg)).append(',');
        sb.append("\"shortMessage\":").append(jsonStr(shortMsg)).append(',');
        sb.append("\"offset\":").append(offset).append(',');
        sb.append("\"length\":").append(length).append(',');
        sb.append("\"replacements\":[");
        List<String> reps = m.getSuggestedReplacements();
        int maxReps = Math.min(reps.size(), 5);
        for (int r = 0; r < maxReps; r++) {
          if (r > 0) sb.append(',');
          sb.append("{\"value\":").append(jsonStr(reps.get(r))).append('}');
        }
        sb.append("],\"rule\":{");
        sb.append("\"id\":").append(jsonStr(ruleId)).append(',');
        sb.append("\"description\":").append(jsonStr(ruleDesc)).append(',');
        sb.append("\"issueType\":").append(jsonStr(issueType)).append(',');
        sb.append("\"category\":{\"id\":").append(jsonStr(catId)).append(",\"name\":").append(jsonStr(catName)).append("}");
        sb.append("}}");
      }
      sb.append("]}");
      sendJson(ex, 200, sb.toString());
    } catch (Exception err) {
      sendJson(ex, 500, "{\"error\":" + jsonStr(String.valueOf(err.getMessage())) + "}");
    }
  }

  private static String extractFormParam(String body, String name) {
    if (body == null || body.isEmpty()) return "";
    String[] pairs = body.split("&");
    for (String pair : pairs) {
      int eq = pair.indexOf('=');
      if (eq <= 0) continue;
      String k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8);
      if (name.equals(k)) {
        return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
      }
    }
    return "";
  }

  private static String stripTags(String s) {
    if (s == null) return "";
    return s.replaceAll("<suggestion>(.*?)</suggestion>", "\"$1\"").replaceAll("<[^>]+>", "");
  }

  private static String jsonStr(String s) {
    if (s == null) return "\"\"";
    StringBuilder out = new StringBuilder(s.length() + 2);
    out.append('"');
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"': out.append("\\\""); break;
        case '\\': out.append("\\\\"); break;
        case '\b': out.append("\\b"); break;
        case '\f': out.append("\\f"); break;
        case '\n': out.append("\\n"); break;
        case '\r': out.append("\\r"); break;
        case '\t': out.append("\\t"); break;
        default:
          if (c < 0x20) {
            out.append(String.format("\\u%04x", (int) c));
          } else {
            out.append(c);
          }
      }
    }
    out.append('"');
    return out.toString();
  }
}
