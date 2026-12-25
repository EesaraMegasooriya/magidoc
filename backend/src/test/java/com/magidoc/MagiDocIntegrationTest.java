package com.magidoc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:magidoc-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class MagiDocIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper mapper;

    @Autowired
    org.springframework.jdbc.core.JdbcTemplate jdbc;

    @Test
    void endToEndCollaborationFlow() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String aliceToken = register("Alice", "alice-" + suffix + "@example.com");
        String bobEmail = "bob-" + suffix + "@example.com";

        // Personal workspace + sample collection are created on sign-up
        JsonNode workspaces = call(get("/api/workspaces"), aliceToken, null, 200);
        assertThat(workspaces).hasSize(1);
        assertThat(workspaces.get(0).get("role").asText()).isEqualTo("OWNER");

        // New team workspace
        JsonNode ws = call(post("/api/workspaces"), aliceToken, "{\"name\":\"Payments API\"}", 201);
        String wsId = ws.get("id").asText();

        // Global environment exists, add a variable environment
        JsonNode envs = call(get("/api/workspaces/" + wsId + "/environments"), aliceToken, null, 200);
        assertThat(envs).hasSize(1);
        assertThat(envs.get(0).get("global").asBoolean()).isTrue();
        call(post("/api/workspaces/" + wsId + "/environments"), aliceToken,
                "{\"name\":\"Dev\",\"variables\":[{\"key\":\"baseUrl\",\"value\":\"http://localhost\",\"enabled\":true}]}",
                201);

        // Collection, folder, request
        JsonNode col = call(post("/api/workspaces/" + wsId + "/collections"), aliceToken,
                "{\"name\":\"Payments\",\"description\":\"# Payments\"}", 201);
        String colId = col.get("id").asText();
        JsonNode folder = call(post("/api/collections/" + colId + "/folders"), aliceToken,
                "{\"name\":\"Charges\"}", 201);
        JsonNode req = call(post("/api/collections/" + colId + "/requests"), aliceToken,
                "{\"name\":\"Create charge\",\"method\":\"POST\",\"url\":\"{{baseUrl}}/charges\",\"folderId\":\""
                        + folder.get("id").asText() + "\",\"headers\":[{\"key\":\"Authorization\",\"value\":\"Bearer secret\",\"enabled\":true}]}",
                201);
        String reqId = req.get("id").asText();
        call(put("/api/requests/" + reqId), aliceToken, "{\"description\":\"Creates a charge\"}", 200);

        JsonNode detail = call(get("/api/collections/" + colId), aliceToken, null, 200);
        assertThat(detail.get("folders")).hasSize(1);
        assertThat(detail.get("requests").get(0).get("description").asText()).isEqualTo("Creates a charge");

        // Folder can't be moved into itself
        call(put("/api/folders/" + folder.get("id").asText() + "/move"), aliceToken,
                "{\"parentId\":\"" + folder.get("id").asText() + "\"}", 400);

        // Export -> import round trip
        JsonNode exported = call(get("/api/collections/" + colId + "/export"), aliceToken, null, 200);
        assertThat(exported.get("items").get(0).get("type").asText()).isEqualTo("folder");
        call(post("/api/workspaces/" + wsId + "/collections/import"), aliceToken, exported.toString(), 201);
        assertThat(call(get("/api/workspaces/" + wsId + "/collections"), aliceToken, null, 200)).hasSize(2);

        // Public share link masks secrets
        JsonNode share = call(post("/api/collections/" + colId + "/shares"), aliceToken, "{}", 201);
        JsonNode docs = call(get("/api/public/docs/" + share.get("token").asText()), null, null, 200);
        assertThat(docs.get("detail").get("requests").get(0).get("headers").get(0).get("value").asText())
                .isEqualTo("••••••");
        call(put("/api/shares/" + share.get("id").asText()), aliceToken, "{\"enabled\":false}", 200);
        call(get("/api/public/docs/" + share.get("token").asText()), null, null, 404);

        // People without an account can't be added by email — they use the join code instead
        call(post("/api/workspaces/" + wsId + "/members"), aliceToken,
                "{\"email\":\"" + bobEmail + "\",\"role\":\"VIEWER\"}", 400);
        assertThat(call(get("/api/workspaces/" + wsId + "/members"), aliceToken, null, 200)
                .get("joinCode").get("enabled").asBoolean()).isFalse();
        call(post("/api/workspaces/" + wsId + "/join-code"), aliceToken, "{\"role\":\"ADMIN\"}", 400);
        JsonNode code = call(post("/api/workspaces/" + wsId + "/join-code"), aliceToken, "{\"role\":\"VIEWER\"}", 200);
        String joinCode = code.get("code").asText();
        assertThat(joinCode).matches("[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}");

        String bobToken = register("Bob", bobEmail);
        call(post("/api/workspaces/join"), bobToken, "{\"code\":\"WRONG-CODE\"}", 404);
        // Codes are case/format-insensitive
        JsonNode joined = call(post("/api/workspaces/join"), bobToken,
                "{\"code\":\" " + joinCode.toLowerCase().replace("-", " ") + " \"}", 200);
        assertThat(joined.get("id").asText()).isEqualTo(wsId);
        assertThat(joined.get("role").asText()).isEqualTo("VIEWER");
        call(post("/api/workspaces/join"), bobToken, "{\"code\":\"" + joinCode + "\"}", 200); // idempotent

        // Non-admins never see the code
        assertThat(call(get("/api/workspaces/" + wsId + "/members"), bobToken, null, 200).get("joinCode").isNull())
                .isTrue();

        // Regenerating invalidates the old code; disabling turns joining off
        String newCode = call(post("/api/workspaces/" + wsId + "/join-code"), aliceToken, "{\"role\":\"EDITOR\"}", 200)
                .get("code").asText();
        assertThat(newCode).isNotEqualTo(joinCode);
        call(delete("/api/workspaces/" + wsId + "/join-code"), aliceToken, null, 204);

        // Viewer can read but not write
        call(get("/api/collections/" + colId), bobToken, null, 200);
        call(post("/api/collections/" + colId + "/requests"), bobToken, "{\"name\":\"Nope\"}", 403);

        // Team grants EDITOR access, which beats Bob's direct VIEWER role
        JsonNode team = call(post("/api/teams"), aliceToken, "{\"name\":\"Backend\"}", 201);
        String teamId = team.get("id").asText();
        call(post("/api/teams/" + teamId + "/members"), aliceToken,
                "{\"email\":\"" + bobEmail + "\",\"role\":\"MEMBER\"}", 201);
        call(post("/api/workspaces/" + wsId + "/teams"), aliceToken,
                "{\"teamId\":\"" + teamId + "\",\"role\":\"EDITOR\"}", 204);
        assertThat(call(get("/api/workspaces/" + wsId), bobToken, null, 200).get("role").asText())
                .isEqualTo("EDITOR");
        call(post("/api/collections/" + colId + "/requests"), bobToken, "{\"name\":\"Now allowed\"}", 201);

        // Bob can't delete the workspace; outsiders get 404
        call(delete("/api/workspaces/" + wsId), bobToken, null, 403);
        String eveToken = register("Eve", "eve-" + suffix + "@example.com");
        call(get("/api/workspaces/" + wsId), eveToken, null, 404);

        // Disabled codes no longer work; after 10 wrong guesses (1 + 9) further attempts are throttled
        call(post("/api/workspaces/join"), eveToken, "{\"code\":\"" + newCode + "\"}", 404);
        for (int i = 0; i < 9; i++) call(post("/api/workspaces/join"), eveToken, "{\"code\":\"AAAA-AAAA\"}", 404);
        call(post("/api/workspaces/join"), eveToken, "{\"code\":\"AAAA-AAAA\"}", 429);

        // Existing users can still be added directly by email
        JsonNode added = call(post("/api/workspaces/" + wsId + "/members"), aliceToken,
                "{\"email\":\"eve-" + suffix + "@example.com\",\"role\":\"VIEWER\"}", 200);
        assertThat(added.get("message").asText()).contains("Eve");

        // Execution validates URLs without leaking exceptions
        JsonNode exec = call(post("/api/workspaces/" + wsId + "/execute"), aliceToken,
                "{\"method\":\"GET\",\"url\":\"{{missing}}/x\"}", 200);
        assertThat(exec.get("error").asText()).contains("unresolved variable");

        // Activity is recorded
        assertThat(call(get("/api/workspaces/" + wsId + "/activity"), aliceToken, null, 200).size())
                .isGreaterThan(3);

        // Unauthenticated access is rejected
        mvc.perform(get("/api/workspaces")).andExpect(status().isUnauthorized());
    }

    @Test
    void mergeImportsAutoMergeAndPreserveIds() throws Exception {
        String token = register("Mia", "mia-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Merge\"}", 201).get("id").asText();

        // Two files describing overlapping APIs become ONE collection
        String fileA = """
                {"magidoc":"1.0","name":"Users API","variables":[{"key":"baseUrl","value":"https://a.test"}],
                 "items":[{"type":"folder","name":"Users","items":[
                   {"type":"request","name":"List users","method":"GET","url":"{{baseUrl}}/users"},
                   {"type":"request","name":"Get user","method":"GET","url":"{{baseUrl}}/users/1"}]}]}
                """;
        String fileB = """
                {"magidoc":"1.0","name":"Users v2","variables":[{"key":"baseUrl","value":"https://b.test"},{"key":"token","value":"x"}],
                 "items":[{"type":"folder","name":"users","items":[
                   {"type":"request","name":"List all users","method":"GET","url":"{{baseUrl}}/users/?page=1","description":"Paged"},
                   {"type":"request","name":"Create user","method":"POST","url":"{{baseUrl}}/users"}]},
                  {"type":"folder","name":"Orders","items":[{"type":"request","name":"Orders","method":"GET","url":"{{baseUrl}}/orders"}]}]}
                """;
        JsonNode merged = call(post("/api/workspaces/" + wsId + "/collections/import-merged"), token,
                "{\"name\":\"Combined\",\"collections\":[" + fileA + "," + fileB + "]}", 201);
        assertThat(merged.get("collection").get("name").asText()).isEqualTo("Combined");
        assertThat(merged.get("requestsAdded").asInt()).isEqualTo(4);   // 2 from A + Create user + Orders
        assertThat(merged.get("requestsUpdated").asInt()).isEqualTo(1); // List users matched by method + URL
        assertThat(merged.get("foldersAdded").asInt()).isEqualTo(2);    // Users + Orders ("users" matched)
        String colId = merged.get("collection").get("id").asText();
        JsonNode vars = merged.get("collection").get("variables");
        assertThat(vars).hasSize(2);
        assertThat(vars.get(0).get("value").asText()).isEqualTo("https://a.test"); // existing value kept

        JsonNode detail = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(detail.get("folders")).hasSize(2);
        assertThat(detail.get("requests")).hasSize(4);
        JsonNode listUsers = null;
        for (JsonNode r : detail.get("requests")) if (r.get("name").asText().equals("List all users")) listUsers = r;
        assertThat(listUsers).isNotNull();
        assertThat(listUsers.get("description").asText()).isEqualTo("Paged");
        String listUsersId = listUsers.get("id").asText();

        // Merging an update into the existing collection keeps request ids
        JsonNode update = call(post("/api/collections/" + colId + "/merge"), token, """
                {"collections":[{"magidoc":"1.0","name":"ignored","items":[
                  {"type":"folder","name":"Users","items":[
                    {"type":"request","name":"List users","method":"GET","url":"{{baseUrl}}/users","description":"v3"},
                    {"type":"request","name":"Delete user","method":"DELETE","url":"{{baseUrl}}/users/1"}]}]}]}
                """, 200);
        assertThat(update.get("requestsUpdated").asInt()).isEqualTo(1);
        assertThat(update.get("requestsAdded").asInt()).isEqualTo(1);
        assertThat(update.get("foldersAdded").asInt()).isZero();
        assertThat(call(get("/api/requests/" + listUsersId), token, null, 200).get("description").asText())
                .isEqualTo("v3");
        assertThat(call(get("/api/collections/" + colId), token, null, 200).get("requests")).hasSize(5);
        call(post("/api/collections/" + colId + "/merge"), token, "{\"collections\":[]}", 400);
    }

    @Test
    void organizeFolderPathsRestructuresAnExistingCollectionInPlace() throws Exception {
        String token = register("Olga", "olga-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"CMS\"}", 201).get("id").asText();
        // Shaped like a collection imported before folder paths were understood
        String cms = """
                {"magidoc":"1.0","name":"CMS V2 Documentation","items":[
                  {"type":"folder","name":"External User","items":[
                     {"type":"folder","name":"Chat","items":[{"type":"request","name":"List chats","method":"GET","url":"{{baseUrl}}/chats"}]}]},
                  {"type":"folder","name":"Internal User","items":[]},
                  {"type":"folder","name":"External User/Quiz","items":[
                     {"type":"request","name":"Get quiz","method":"GET","url":"{{baseUrl}}/quiz"}]},
                  {"type":"folder","name":"external user/Chat","items":[
                     {"type":"request","name":"Send message","method":"POST","url":"{{baseUrl}}/chats"}]},
                  {"type":"folder","name":"External User/Session/All Sessions","items":[
                     {"type":"request","name":"All","method":"GET","url":"{{baseUrl}}/sessions"}]},
                  {"type":"folder","name":"External User/Session/Physical","items":[
                     {"type":"request","name":"Physical","method":"GET","url":"{{baseUrl}}/sessions/physical"}]},
                  {"type":"folder","name":"Internal User/Conferences","items":[
                     {"type":"request","name":"Conferences/Create","method":"POST","url":"{{baseUrl}}/conferences"}]},
                  {"type":"folder","name":"GET /legacy","items":[]},
                  {"type":"request","name":"Internal User/Ping","method":"GET","url":"{{baseUrl}}/ping"}
                ]}
                """;
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, cms, 201).get("id").asText();
        JsonNode before = call(get("/api/collections/" + colId), token, null, 200);
        String quizRequestId = idOf(before.get("requests"), "Get quiz");
        assertThat(before.get("requests")).hasSize(7);

        JsonNode result = call(post("/api/collections/" + colId + "/organize-folder-paths"), token, null, 200);
        assertThat(result.get("foldersMerged").asInt()).isEqualTo(1);   // "external user/Chat" → existing Chat
        assertThat(result.get("foldersCreated").asInt()).isEqualTo(2);  // Session + Conferences/ (for the request)
        assertThat(result.get("requestsMoved").asInt()).isEqualTo(2);   // Internal User/Ping, Conferences/Create

        JsonNode after = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(after)).isEqualTo(
                "External User[Chat[List chats, Send message], Quiz[Get quiz], Session[All Sessions[All], Physical[Physical]]], "
                        + "Internal User[Conferences[Conferences[Create]], Ping], GET /legacy[]");
        assertThat(after.get("requests")).hasSize(7);                    // nothing lost
        assertThat(idOf(after.get("requests"), "Get quiz")).isEqualTo(quizRequestId); // ids preserved

        // Running again changes nothing
        JsonNode again = call(post("/api/collections/" + colId + "/organize-folder-paths"), token, null, 200);
        assertThat(again.get("foldersMoved").asInt() + again.get("foldersMerged").asInt()
                + again.get("foldersCreated").asInt() + again.get("requestsMoved").asInt()).isZero();
    }

    @Test
    void integrationStatusIsMarkedSeparatelyAndKeptPrivate() throws Exception {
        String token = register("Ivy", "ivy-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Status\"}", 201).get("id").asText();
        String col = """
                {"magidoc":"1.0","name":"Shop","items":[
                  {"type":"request","name":"List orders","method":"GET","url":"/orders","integrationStatus":"integrated"},
                  {"type":"request","name":"Create order","method":"POST","url":"/orders","integrationStatus":"bogus"},
                  {"type":"request","name":"Refund","method":"POST","url":"/refunds"}
                ]}
                """;
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, col, 201).get("id").asText();
        JsonNode detail = call(get("/api/collections/" + colId), token, null, 200);
        String listId = idOf(detail.get("requests"), "List orders");
        String createId = idOf(detail.get("requests"), "Create order");
        // Imported statuses are parsed leniently; unknown ones are dropped rather than failing the import
        assertThat(statusOf(detail, "List orders")).isEqualTo("INTEGRATED");
        assertThat(statusOf(detail, "Create order")).isNull();
        assertThat(statusOf(detail, "Refund")).isNull();

        JsonNode marked = call(put("/api/requests/" + createId + "/integration-status"), token, "{\"status\":\"IN_PROGRESS\"}", 200);
        assertThat(marked.get("integrationStatus").asText()).isEqualTo("IN_PROGRESS");
        call(put("/api/requests/" + createId + "/integration-status"), token, "{\"status\":\"DONE\"}", 400);

        // A normal save (which never sends the status) leaves it alone
        call(put("/api/requests/" + createId), token, "{\"name\":\"Create order v2\"}", 200);
        assertThat(call(get("/api/requests/" + createId), token, null, 200).get("integrationStatus").asText()).isEqualTo("IN_PROGRESS");

        // null clears it
        assertThat(call(put("/api/requests/" + listId + "/integration-status"), token, "{\"status\":null}", 200)
                .get("integrationStatus").isNull()).isTrue();

        // Survives export → duplicate, and is never exposed in public docs
        JsonNode exported = call(get("/api/collections/" + colId + "/export"), token, null, 200);
        assertThat(exported.toString()).contains("\"integrationStatus\":\"IN_PROGRESS\"");
        String copyId = call(post("/api/collections/" + colId + "/duplicate"), token, null, 201).get("id").asText();
        assertThat(statusOf(call(get("/api/collections/" + copyId), token, null, 200), "Create order v2")).isEqualTo("IN_PROGRESS");
        JsonNode share = call(post("/api/collections/" + colId + "/shares"), token, "{}", 201);
        JsonNode docs = call(get("/api/public/docs/" + share.get("token").asText()), null, null, 200);
        assertThat(docs.toString()).doesNotContain("IN_PROGRESS");

        // Viewers can see statuses but not change them
        String code = call(post("/api/workspaces/" + wsId + "/join-code"), token, "{\"role\":\"VIEWER\"}", 200).get("code").asText();
        String viewer = register("Vic", "vic-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + code + "\"}", 200);
        assertThat(statusOf(call(get("/api/collections/" + colId), viewer, null, 200), "Create order v2")).isEqualTo("IN_PROGRESS");
        call(put("/api/requests/" + createId + "/integration-status"), viewer, "{\"status\":\"INTEGRATED\"}", 403);
    }

    @Test
    void mergeNeverCollapsesDifferentRequestsThatShareAUrl() throws Exception {
        String token = register("Sam", "sam-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Safe\"}", 201).get("id").asText();
        // Shaped like the CMS file: several different requests share one URL, and two share a name.
        String file = """
                {"magidoc":"1.0","name":"CMS","items":[
                  {"type":"folder","name":"Upload","items":[
                    {"type":"request","name":"Feature Image","method":"POST","url":"{{baseUrl}}/conf/{{id}}/feature_image/upload",
                     "headers":[{"id":"row-1","key":"X-Client","value":"web","enabled":true}],
                     "body":{"mode":"form-data","raw":"","fields":[{"id":"row-2","key":"file","value":"","enabled":true}]},
                     "examples":[{"id":"ex-1","name":"OK","status":200,"body":"{}","createdAt":"2026-01-01T00:00:00Z"}]},
                    {"type":"request","name":"Footer Image","method":"POST","url":"{{baseUrl}}/conf/{{id}}/feature_image/upload"},
                    {"type":"request","name":"Header Image","method":"POST","url":"{{baseUrl}}/conf/{{id}}/feature_image/upload"}]},
                  {"type":"folder","name":"Participants","items":[
                    {"type":"request","name":"Create Institute","method":"PATCH","url":"{{baseUrl}}/reg/{{d}}/update"},
                    {"type":"request","name":"Save Fee","method":"PATCH","url":"{{baseUrl}}/reg/{{d}}/update"}]},
                  {"type":"folder","name":"Conferences","items":[
                    {"type":"request","name":"Conference List","method":"GET","url":""},
                    {"type":"request","name":"Conference List","method":"GET","url":"{{baseUrl}}/conference/list"}]}
                ]}
                """;
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, file, 201).get("id").asText();
        JsonNode before = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(before.get("requests")).hasSize(7);

        // Re-merging the same content changes nothing and leaves no restore point behind — even though a fresh
        // export gives every header/field/example a new id and timestamp
        String reExported = file.replace("row-1", "row-9").replace("row-2", "row-8").replace("ex-1", "ex-7")
                .replace("2026-01-01T00:00:00Z", "2026-11-30T10:00:00Z");
        JsonNode same = call(post("/api/collections/" + colId + "/merge"), token, "{\"collections\":[" + reExported + "]}", 200);
        assertThat(same.get("requestsAdded").asInt()).isZero();
        assertThat(same.get("requestsUpdated").asInt()).isZero();
        assertThat(same.get("requestsUnchanged").asInt()).isEqualTo(7);
        assertThat(same.get("restorePointId").isNull()).isTrue();
        assertThat(call(get("/api/collections/" + colId + "/snapshots"), token, null, 200)).isEmpty();
        JsonNode after = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(after)).isEqualTo(tree(before));
        for (String n : new String[]{"Feature Image", "Footer Image", "Header Image", "Create Institute", "Save Fee"}) {
            assertThat(idOf(after.get("requests"), n)).isEqualTo(idOf(before.get("requests"), n));
        }

        // A file that adds a description to one of the shared-URL requests updates exactly that one
        String edited = file.replace("\"name\":\"Footer Image\",", "\"name\":\"Footer Image\",\"description\":\"Footer art\",");
        JsonNode upd = call(post("/api/collections/" + colId + "/merge"), token, "{\"collections\":[" + edited + "]}", 200);
        assertThat(upd.get("requestsUpdated").asInt()).isEqualTo(1);
        assertThat(upd.get("requestsAdded").asInt()).isZero();
        String footerId = idOf(before.get("requests"), "Footer Image");
        assertThat(call(get("/api/requests/" + footerId), token, null, 200).get("description").asText()).isEqualTo("Footer art");
        assertThat(call(get("/api/requests/" + idOf(before.get("requests"), "Feature Image")), token, null, 200)
                .get("description").asText()).isEmpty();
    }

    @Test
    void mergePreviewAndRestorePointsRollBackExactly() throws Exception {
        String token = register("Rae", "rae-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Rollback\"}", 201).get("id").asText();
        String original = """
                {"magidoc":"1.0","name":"Shop","items":[
                  {"type":"folder","name":"Orders","items":[
                    {"type":"request","name":"List orders","method":"GET","url":"/orders","description":"v1"},
                    {"type":"request","name":"Cancel order","method":"DELETE","url":"/orders/1"}]}]}
                """;
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, original, 201).get("id").asText();
        JsonNode v1 = call(get("/api/collections/" + colId), token, null, 200);
        String listId = idOf(v1.get("requests"), "List orders");
        String cancelId = idOf(v1.get("requests"), "Cancel order");
        call(put("/api/requests/" + listId + "/integration-status"), token, "{\"status\":\"INTEGRATED\"}", 200);
        v1 = call(get("/api/collections/" + colId), token, null, 200);

        String incoming = """
                {"collections":[{"magidoc":"1.0","name":"Shop v2","items":[
                  {"type":"folder","name":"Orders","items":[
                    {"type":"request","name":"List orders","method":"GET","url":"/orders","description":"v2"}]},
                  {"type":"folder","name":"Refunds","items":[
                    {"type":"request","name":"Refund","method":"POST","url":"/refunds"}]}]}]}
                """;
        // Preview: reports the result but saves nothing
        JsonNode preview = call(post("/api/collections/" + colId + "/merge").param("dryRun", "true"), token, incoming, 200);
        assertThat(preview.get("dryRun").asBoolean()).isTrue();
        assertThat(preview.get("requestsAdded").asInt()).isEqualTo(1);
        assertThat(preview.get("requestsUpdated").asInt()).isEqualTo(1);
        assertThat(preview.get("foldersAdded").asInt()).isEqualTo(1);
        assertThat(tree(call(get("/api/collections/" + colId), token, null, 200))).isEqualTo(tree(v1));
        assertThat(call(get("/api/collections/" + colId + "/snapshots"), token, null, 200)).isEmpty();

        // Real merge takes a restore point first
        JsonNode merged = call(post("/api/collections/" + colId + "/merge"), token, incoming, 200);
        String restorePoint = merged.get("restorePointId").asText();
        JsonNode v2 = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(v2.get("requests")).hasSize(3);
        JsonNode points = call(get("/api/collections/" + colId + "/snapshots"), token, null, 200);
        assertThat(points).hasSize(1);
        assertThat(points.get(0).get("label").asText()).isEqualTo("Before merging “Shop v2”");
        assertThat(points.get(0).get("automatic").asBoolean()).isTrue();
        assertThat(points.get(0).get("requestCount").asInt()).isEqualTo(2);

        // Later someone deletes a request; then the merge is rolled back
        call(delete("/api/requests/" + cancelId), token, null, 204);
        JsonNode restored = call(post("/api/collections/" + colId + "/snapshots/" + restorePoint + "/restore"), token, null, 200);
        assertThat(restored.get("requestCount").asInt()).isEqualTo(2);
        JsonNode back = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(back)).isEqualTo(tree(v1));
        assertThat(idOf(back.get("requests"), "Cancel order")).isEqualTo(cancelId);        // re-created with its id
        JsonNode list = call(get("/api/requests/" + listId), token, null, 200);
        assertThat(list.get("description").asText()).isEqualTo("v1");
        assertThat(list.get("integrationStatus").asText()).isEqualTo("INTEGRATED");
        assertThat(back.get("folders")).hasSize(1);                                         // Refunds removed

        // The restore itself can be undone
        String backupId = restored.get("backupId").asText();
        call(post("/api/collections/" + colId + "/snapshots/" + backupId + "/restore"), token, null, 200);
        JsonNode redo = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(redo.get("requests")).hasSize(2);                                       // v2 minus the deleted one
        assertThat(call(get("/api/requests/" + listId), token, null, 200).get("description").asText()).isEqualTo("v2");

        // Manual restore points; viewers can list but not restore
        call(post("/api/collections/" + colId + "/snapshots"), token, "{\"label\":\"Before demo\"}", 201);
        String code = call(post("/api/workspaces/" + wsId + "/join-code"), token, "{\"role\":\"VIEWER\"}", 200).get("code").asText();
        String viewer = register("Val", "val-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + code + "\"}", 200);
        JsonNode seen = call(get("/api/collections/" + colId + "/snapshots"), viewer, null, 200);
        assertThat(seen.get(0).get("label").asText()).isEqualTo("Before demo");
        assertThat(seen.get(0).get("createdByName").asText()).isEqualTo("Rae");
        call(post("/api/collections/" + colId + "/snapshots/" + restorePoint + "/restore"), viewer, null, 403);
    }

    @Test
    void bulkMoveDeleteAndGroupingAreSafeAndUndoable() throws Exception {
        String token = register("Bo", "bo-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Bulk\"}", 201).get("id").asText();
        String file = """
                {"magidoc":"1.0","name":"API","items":[
                  {"type":"folder","name":"Auth","items":[
                    {"type":"request","name":"Login","method":"GET","url":"/login"},
                    {"type":"request","name":"login","method":"POST","url":"/login"},
                    {"type":"request","name":"Login ","method":"PATCH","url":"/login"},
                    {"type":"request","name":"Logout","method":"POST","url":"/logout"}]},
                  {"type":"folder","name":"Old","items":[
                    {"type":"folder","name":"Older","items":[{"type":"request","name":"Deep","method":"GET","url":"/deep"}]},
                    {"type":"request","name":"Legacy","method":"GET","url":"/legacy"}]},
                  {"type":"request","name":"Ping","method":"GET","url":"/ping"},
                  {"type":"request","name":"Health","method":"GET","url":"/health"}
                ]}
                """;
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, file, 201).get("id").asText();
        JsonNode d = call(get("/api/collections/" + colId), token, null, 200);
        String auth = folderId(d, "Auth");
        String old = folderId(d, "Old");
        String older = folderId(d, "Older");

        // Group same-name requests: Login/login/"Login " → one "Login" folder inside Auth; Logout stays
        JsonNode grouped = call(post("/api/collections/" + colId + "/group-same-names"), token, null, 200);
        assertThat(grouped.get("groups").asInt()).isEqualTo(1);
        assertThat(grouped.get("foldersCreated").asInt()).isEqualTo(1);
        assertThat(grouped.get("requestsMoved").asInt()).isEqualTo(3);
        d = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(d)).startsWith("Auth[Login[Login, login, Login], Logout]");
        // Running it again changes nothing (they're already in a folder of their name)
        JsonNode again = call(post("/api/collections/" + colId + "/group-same-names"), token, null, 200);
        assertThat(again.get("groups").asInt()).isZero();
        assertThat(again.get("restorePointId").isNull()).isTrue();

        // Move: Ping + Health + the Old folder into Auth; Deep is inside Old so it travels along
        JsonNode moved = call(post("/api/collections/" + colId + "/bulk-move"), token, "{\"requestIds\":[\"" + idOf(d.get("requests"), "Ping")
                + "\",\"" + idOf(d.get("requests"), "Health") + "\",\"" + idOf(d.get("requests"), "Deep") + "\"],\"folderIds\":[\"" + old
                + "\"],\"targetFolderId\":\"" + auth + "\"}", 200);
        assertThat(moved.get("requests").asInt()).isEqualTo(2);
        assertThat(moved.get("folders").asInt()).isEqualTo(1);
        d = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(d)).isEqualTo("Auth[Login[Login, login, Login], Old[Older[Deep], Legacy], Logout, Ping, Health]");

        // A folder can't go into itself or its own sub-folder; foreign ids are refused; nothing changes
        call(post("/api/collections/" + colId + "/bulk-move"), token, "{\"folderIds\":[\"" + old + "\"],\"targetFolderId\":\"" + older + "\"}", 400);
        call(post("/api/collections/" + colId + "/bulk-delete"), token, "{\"requestIds\":[\"" + UUID.randomUUID() + "\"]}", 400);
        assertThat(tree(call(get("/api/collections/" + colId), token, null, 200))).isEqualTo(tree(d));

        // Delete: the Old folder (with Older/Deep and Legacy inside) plus Ping
        JsonNode deleted = call(post("/api/collections/" + colId + "/bulk-delete"), token, "{\"requestIds\":[\""
                + idOf(d.get("requests"), "Ping") + "\",\"" + idOf(d.get("requests"), "Legacy") + "\"],\"folderIds\":[\"" + old + "\"]}", 200);
        assertThat(deleted.get("requests").asInt()).isEqualTo(3);    // Ping + Deep + Legacy
        assertThat(deleted.get("folders").asInt()).isEqualTo(2);     // Old + Older
        assertThat(deleted.get("insideFolders").asInt()).isEqualTo(2);
        JsonNode afterDelete = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(afterDelete)).isEqualTo("Auth[Login[Login, login, Login], Logout, Health]");

        // Each change saved a restore point; rolling back the delete brings everything back with the same ids
        JsonNode points = call(get("/api/collections/" + colId + "/snapshots"), token, null, 200);
        assertThat(points).hasSize(3);
        assertThat(points.get(0).get("label").asText()).isEqualTo("Before deleting 2 items");
        assertThat(points.get(1).get("label").asText()).isEqualTo("Before moving 3 items");
        assertThat(points.get(2).get("label").asText()).isEqualTo("Before grouping same-name requests");
        call(post("/api/collections/" + colId + "/snapshots/" + deleted.get("restorePointId").asText() + "/restore"), token, null, 200);
        JsonNode restored = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(tree(restored)).isEqualTo(tree(d));
        assertThat(idOf(restored.get("requests"), "Deep")).isEqualTo(idOf(d.get("requests"), "Deep"));

        // Viewers can't change anything
        String code = call(post("/api/workspaces/" + wsId + "/join-code"), token, "{\"role\":\"VIEWER\"}", 200).get("code").asText();
        String viewer = register("Vee", "vee-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + code + "\"}", 200);
        call(post("/api/collections/" + colId + "/bulk-delete"), viewer, "{\"folderIds\":[\"" + auth + "\"]}", 403);
        call(post("/api/collections/" + colId + "/group-same-names"), viewer, null, 403);
    }

    @Test
    void documentsLiveInTheTreeAndTravelWithEveryFeature() throws Exception {
        String token = register("Dee", "dee-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Docs\"}", 201).get("id").asText();
        String colId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, """
                {"magidoc":"1.0","name":"API","items":[
                  {"type":"folder","name":"Documents","items":[]},
                  {"type":"folder","name":"Auth","items":[{"type":"request","name":"Login","method":"POST","url":"/login"}]}]}
                """, 201).get("id").asText();
        JsonNode d = call(get("/api/collections/" + colId), token, null, 200);
        String docsFolder = folderId(d, "Documents");
        String authFolder = folderId(d, "Auth");
        assertThat(d.get("pages")).isEmpty();

        // Create (in a folder and at the top), then edit with conflict protection
        JsonNode guide = call(post("/api/collections/" + colId + "/pages"), token,
                "{\"name\":\"Getting started\",\"folderId\":\"" + docsFolder + "\",\"content\":\"# Hello\"}", 201);
        String guideId = guide.get("id").asText();
        assertThat(guide.get("version").asLong()).isZero();
        assertThat(guide.get("updatedByName").asText()).isEqualTo("Dee");
        call(post("/api/collections/" + colId + "/pages"), token, "{\"name\":\"Changelog\"}", 201);
        call(post("/api/collections/" + colId + "/pages"), token, "{\"name\":\"\"}", 400);
        call(post("/api/collections/" + colId + "/pages"), token, "{\"name\":\"x\",\"folderId\":\"" + UUID.randomUUID() + "\"}", 400);
        JsonNode saved = call(put("/api/pages/" + guideId), token, "{\"content\":\"# Hello v2\",\"version\":0}", 200);
        assertThat(saved.get("version").asLong()).isEqualTo(1);
        call(put("/api/pages/" + guideId), token, "{\"content\":\"stale\",\"version\":0}", 409);   // someone saved first
        call(put("/api/pages/" + guideId), token, "{\"name\":\"  \",\"version\":1}", 400);
        d = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(d.get("pages")).hasSize(2);
        assertThat(pageContent(d, "Getting started")).isEqualTo("# Hello v2");

        // Export → the documents are in the file; duplicate copies them; public docs show them
        JsonNode exported = call(get("/api/collections/" + colId + "/export"), token, null, 200);
        assertThat(exported.toString()).contains("\"type\":\"page\"", "\"name\":\"Getting started\"", "\"content\":\"# Hello v2\"");
        String copyId = call(post("/api/collections/" + colId + "/duplicate"), token, null, 201).get("id").asText();
        assertThat(pageContent(call(get("/api/collections/" + copyId), token, null, 200), "Getting started")).isEqualTo("# Hello v2");
        JsonNode share = call(post("/api/collections/" + colId + "/shares"), token, "{}", 201);
        JsonNode pub = call(get("/api/public/docs/" + share.get("token").asText()), null, null, 200);
        assertThat(pub.get("detail").get("pages")).hasSize(2);

        // Merging the same export changes nothing; a changed document is updated in place, a new one added
        JsonNode same = call(post("/api/collections/" + colId + "/merge"), token, "{\"collections\":[" + exported + "]}", 200);
        assertThat(same.get("pagesAdded").asInt() + same.get("pagesUpdated").asInt()).isZero();
        assertThat(same.get("restorePointId").isNull()).isTrue();
        String changed = exported.toString().replace("# Hello v2", "# Hello v3")
                .replace("\"items\":[{\"type\":\"folder\",\"name\":\"Documents\"",
                        "\"items\":[{\"type\":\"page\",\"name\":\"FAQ\",\"content\":\"Q&A\"},{\"type\":\"folder\",\"name\":\"Documents\"");
        JsonNode merged = call(post("/api/collections/" + colId + "/merge"), token, "{\"collections\":[" + changed + "]}", 200);
        assertThat(merged.get("pagesUpdated").asInt()).isEqualTo(1);
        assertThat(merged.get("pagesAdded").asInt()).isEqualTo(1);
        d = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(pageId(d, "Getting started")).isEqualTo(guideId);                 // same document, new text
        assertThat(pageContent(d, "Getting started")).isEqualTo("# Hello v3");
        assertThat(d.get("pages")).hasSize(3);

        // Bulk: move the guide into Auth, then delete Auth (the guide goes with it), then roll back
        JsonNode moved = call(post("/api/collections/" + colId + "/bulk-move"), token,
                "{\"pageIds\":[\"" + guideId + "\"],\"targetFolderId\":\"" + authFolder + "\"}", 200);
        assertThat(moved.get("pages").asInt()).isEqualTo(1);
        JsonNode before = call(get("/api/collections/" + colId), token, null, 200);
        JsonNode deleted = call(post("/api/collections/" + colId + "/bulk-delete"), token, "{\"folderIds\":[\"" + authFolder + "\"]}", 200);
        assertThat(deleted.get("pages").asInt()).isEqualTo(1);
        assertThat(deleted.get("requests").asInt()).isEqualTo(1);
        assertThat(call(get("/api/collections/" + colId), token, null, 200).get("pages")).hasSize(2);
        call(post("/api/collections/" + colId + "/snapshots/" + deleted.get("restorePointId").asText() + "/restore"), token, null, 200);
        JsonNode restored = call(get("/api/collections/" + colId), token, null, 200);
        assertThat(restored.get("pages")).hasSize(3);
        assertThat(pageId(restored, "Getting started")).isEqualTo(guideId);
        assertThat(pageContent(restored, "Getting started")).isEqualTo("# Hello v3");
        for (JsonNode p : restored.get("pages")) {
            if (p.get("id").asText().equals(guideId)) assertThat(p.get("folderId").asText()).isEqualTo(authFolder);
        }
        assertThat(tree(restored)).isEqualTo(tree(before));

        // Viewers can read but not change documents
        String code = call(post("/api/workspaces/" + wsId + "/join-code"), token, "{\"role\":\"VIEWER\"}", 200).get("code").asText();
        String viewer = register("Vin", "vin-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + code + "\"}", 200);
        assertThat(call(get("/api/collections/" + colId), viewer, null, 200).get("pages")).hasSize(3);
        call(post("/api/collections/" + colId + "/pages"), viewer, "{\"name\":\"Nope\"}", 403);
        call(put("/api/pages/" + guideId), viewer, "{\"content\":\"x\",\"version\":99}", 403);
        call(delete("/api/pages/" + guideId), viewer, null, 403);
        call(delete("/api/pages/" + guideId), token, null, 204);
        call(delete("/api/pages/" + guideId), token, null, 404);
    }

    @Autowired
    com.magidoc.user.UserRepository userRepository;

    @Autowired
    com.magidoc.user.AvatarBackfill avatarBackfill;

    @Test
    void everyoneGetsAnIllustratedAvatarAndCanChangeIt() throws Exception {
        String email = "ava-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String token = register("Ava", email);
        JsonNode me = call(get("/api/users/me"), token, null, 200);
        assertThat(me.get("avatar").asText()).matches("v1:[a-z0-9]{10}");     // random one on sign-up

        JsonNode changed = call(put("/api/users/me"), token, "{\"name\":\"Ava\",\"avatar\":\"v1:abc123xyz\"}", 200);
        assertThat(changed.get("avatar").asText()).isEqualTo("v1:abc123xyz");
        call(put("/api/users/me"), token, "{\"name\":\"Ava\",\"avatar\":\"<svg onload=x>\"}", 400);
        call(put("/api/users/me"), token, "{\"name\":\"Ava\",\"avatar\":\"v2:abc123xyz\"}", 400);
        assertThat(call(put("/api/users/me"), token, "{\"name\":\"Ava B\"}", 200).get("avatar").asText())
                .isEqualTo("v1:abc123xyz");                                      // omitted = unchanged
        assertThat(call(put("/api/users/me"), token, "{\"name\":\"Ava\",\"avatar\":\"\"}", 200).get("avatar").isNull())
                .isTrue();                                                       // "" = initials

        // Teammates see it
        call(put("/api/users/me"), token, "{\"name\":\"Ava\",\"avatar\":\"v1:teammate1\"}", 200);
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Pics\"}", 201).get("id").asText();
        assertThat(call(get("/api/workspaces/" + wsId + "/members"), token, null, 200).get("members").get(0).get("avatar").asText())
                .isEqualTo("v1:teammate1");

        // Accounts from before avatars existed get a random one at start-up
        var u = userRepository.findByEmailIgnoreCase(email).orElseThrow();
        u.setAvatar(null);
        userRepository.saveAndFlush(u);
        avatarBackfill.run(null);
        assertThat(userRepository.findByEmailIgnoreCase(email).orElseThrow().getAvatar()).matches("v1:[a-z0-9]{10}");
    }

    private static String pageContent(JsonNode detail, String name) {
        for (JsonNode p : detail.get("pages")) if (p.get("name").asText().equals(name)) return p.get("content").asText();
        throw new AssertionError("no document " + name);
    }

    private static String pageId(JsonNode detail, String name) {
        for (JsonNode p : detail.get("pages")) if (p.get("name").asText().equals(name)) return p.get("id").asText();
        throw new AssertionError("no document " + name);
    }

    private static String folderId(JsonNode detail, String name) {
        for (JsonNode f : detail.get("folders")) if (f.get("name").asText().equals(name)) return f.get("id").asText();
        throw new AssertionError("no folder " + name);
    }

    private static String statusOf(JsonNode detail, String name) {
        for (JsonNode r : detail.get("requests")) {
            if (r.get("name").asText().equals(name)) {
                JsonNode s = r.get("integrationStatus");
                return s == null || s.isNull() ? null : s.asText();
            }
        }
        throw new AssertionError("no request " + name);
    }

    private static String idOf(JsonNode requests, String name) {
        for (JsonNode r : requests) if (r.get("name").asText().equals(name)) return r.get("id").asText();
        throw new AssertionError("no request " + name);
    }

    /** Folder tree as "Folder[child, child]", folders by sort order then requests — like the sidebar. */
    private static String tree(JsonNode detail) {
        return children(detail, null);
    }

    private static String children(JsonNode detail, String parentId) {
        java.util.List<JsonNode> fs = new java.util.ArrayList<>();
        detail.get("folders").forEach(f -> {
            String p = f.get("parentId").isNull() ? null : f.get("parentId").asText();
            if (java.util.Objects.equals(p, parentId)) fs.add(f);
        });
        fs.sort(java.util.Comparator.comparingInt((JsonNode f) -> f.get("sortOrder").asInt()));
        java.util.List<String> parts = new java.util.ArrayList<>();
        for (JsonNode f : fs) parts.add(f.get("name").asText() + "[" + children(detail, f.get("id").asText()) + "]");
        detail.get("requests").forEach(r -> {
            String p = r.get("folderId").isNull() ? null : r.get("folderId").asText();
            if (java.util.Objects.equals(p, parentId)) parts.add(r.get("name").asText());
        });
        return String.join(", ", parts);
    }

    @Test
    void websocketConnectionsAreSavedPerWorkspace() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String owner = register("Wes", "wes-" + suffix + "@example.com");
        String wsId = call(post("/api/workspaces"), owner, "{\"name\":\"Realtime\"}", 201).get("id").asText();

        JsonNode created = call(post("/api/workspaces/" + wsId + "/websockets"), owner,
                "{\"name\":\"Echo\",\"url\":\"wss://echo.websocket.org\"}", 201);
        String id = created.get("id").asText();
        JsonNode updated = call(put("/api/websockets/" + id), owner,
                "{\"protocols\":[\"json\"],\"messages\":[{\"id\":\"m1\",\"name\":\"Ping\",\"body\":\"{\\\"type\\\":\\\"ping\\\"}\",\"format\":\"json\"}]}",
                200);
        assertThat(updated.get("protocols").get(0).asText()).isEqualTo("json");
        assertThat(updated.get("messages").get(0).get("name").asText()).isEqualTo("Ping");
        call(put("/api/websockets/" + id), owner, "{\"protocols\":[\"\"]}", 400);
        assertThat(call(get("/api/workspaces/" + wsId + "/websockets"), owner, null, 200)).hasSize(1);
        call(post("/api/websockets/" + id + "/duplicate"), owner, null, 201);

        // Viewers can read but not change saved connections; outsiders see nothing
        String code = call(post("/api/workspaces/" + wsId + "/join-code"), owner, "{\"role\":\"VIEWER\"}", 200)
                .get("code").asText();
        String viewer = register("Val", "val-" + suffix + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + code + "\"}", 200);
        assertThat(call(get("/api/workspaces/" + wsId + "/websockets"), viewer, null, 200)).hasSize(2);
        call(post("/api/workspaces/" + wsId + "/websockets"), viewer, "{\"name\":\"Nope\"}", 403);
        call(delete("/api/websockets/" + id), viewer, null, 403);
        String outsider = register("Oz", "oz-" + suffix + "@example.com");
        call(get("/api/workspaces/" + wsId + "/websockets"), outsider, null, 404);
        call(delete("/api/websockets/" + id), owner, null, 204);
    }

    @Test
    void textSpaceSharesNotesAndCodeWithConflictProtection() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String owner = register("Tess", "tess-" + suffix + "@example.com");
        String wsId = call(post("/api/workspaces"), owner, "{\"name\":\"Shared texts\"}", 201).get("id").asText();

        JsonNode note = call(post("/api/workspaces/" + wsId + "/snippets"), owner,
                "{\"title\":\"Deploy steps\",\"kind\":\"NOTE\",\"content\":\"# Deploy\\nRun 100% of tests\"}", 201);
        String noteId = note.get("id").asText();
        assertThat(note.get("language").isNull()).isTrue();
        assertThat(note.get("canDelete").asBoolean()).isTrue();
        JsonNode code = call(post("/api/workspaces/" + wsId + "/snippets"), owner,
                "{\"title\":\"Auth header\",\"kind\":\"CODE\",\"content\":\"Authorization: Bearer x\"}", 201);
        assertThat(code.get("language").asText()).isEqualTo("plaintext");
        call(post("/api/workspaces/" + wsId + "/snippets"), owner,
                "{\"title\":\"Bad\",\"kind\":\"CODE\",\"language\":\"Not A Lang!\"}", 400);

        // Search: matches title or content; % is treated literally
        assertThat(call(get("/api/workspaces/" + wsId + "/snippets").param("q", "BEARER"), owner, null, 200)).hasSize(1);
        assertThat(call(get("/api/workspaces/" + wsId + "/snippets").param("q", "100%"), owner, null, 200)).hasSize(1);
        assertThat(call(get("/api/workspaces/" + wsId + "/snippets").param("q", "%%_"), owner, null, 200)).isEmpty();
        assertThat(call(get("/api/workspaces/" + wsId + "/snippets"), owner, null, 200)).hasSize(2);

        // Editing requires the version you started from; stale versions are rejected
        long v0 = note.get("version").asLong();
        JsonNode edited = call(put("/api/snippets/" + noteId), owner,
                "{\"content\":\"v1\",\"version\":" + v0 + "}", 200);
        long v1 = edited.get("version").asLong();
        assertThat(v1).isGreaterThan(v0);
        call(put("/api/snippets/" + noteId), owner, "{\"content\":\"stale\",\"version\":" + v0 + "}", 409);

        // Pinning never invalidates someone's in-progress edit
        JsonNode pinned = call(put("/api/snippets/" + noteId + "/pin"), owner, "{\"pinned\":true}", 200);
        assertThat(pinned.get("pinned").asBoolean()).isTrue();
        assertThat(pinned.get("version").asLong()).isEqualTo(v1);
        call(put("/api/snippets/" + noteId), owner, "{\"content\":\"v2\",\"version\":" + v1 + "}", 200);
        assertThat(call(get("/api/workspaces/" + wsId + "/snippets"), owner, null, 200).get(0).get("id").asText())
                .isEqualTo(noteId); // pinned first

        // Editors can edit others' texts but only the author/admin can delete; viewers read only
        String editorCode = call(post("/api/workspaces/" + wsId + "/join-code"), owner, "{\"role\":\"EDITOR\"}", 200).get("code").asText();
        String editor = register("Ed", "ed-" + suffix + "@example.com");
        call(post("/api/workspaces/join"), editor, "{\"code\":\"" + editorCode + "\"}", 200);
        JsonNode asEditor = call(get("/api/snippets/" + noteId), editor, null, 200);
        assertThat(asEditor.get("canDelete").asBoolean()).isFalse();
        assertThat(asEditor.get("createdBy").get("name").asText()).isEqualTo("Tess");
        JsonNode editorSave = call(put("/api/snippets/" + noteId), editor,
                "{\"content\":\"edited by Ed\",\"version\":" + asEditor.get("version").asLong() + "}", 200);
        assertThat(editorSave.get("updatedBy").get("name").asText()).isEqualTo("Ed");
        call(delete("/api/snippets/" + noteId), editor, null, 403);

        String viewerCode = call(post("/api/workspaces/" + wsId + "/join-code"), owner, "{\"role\":\"VIEWER\"}", 200).get("code").asText();
        String viewer = register("Vi", "vi-" + suffix + "@example.com");
        call(post("/api/workspaces/join"), viewer, "{\"code\":\"" + viewerCode + "\"}", 200);
        assertThat(call(get("/api/snippets/" + noteId), viewer, null, 200).get("content").asText()).isEqualTo("edited by Ed");
        call(post("/api/workspaces/" + wsId + "/snippets"), viewer, "{\"title\":\"x\",\"kind\":\"NOTE\"}", 403);

        String outsider = register("Out", "out-" + suffix + "@example.com");
        call(get("/api/snippets/" + noteId), outsider, null, 404);

        call(delete("/api/snippets/" + noteId), owner, null, 204);
        call(get("/api/snippets/" + noteId), owner, null, 404);
    }

    @Test
    void requestTestsAreSavedCopiedExportedAndRestored() throws Exception {
        String token = register("Tess", "tess-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Tests WS\"}", 201).get("id").asText();
        String colId = call(post("/api/workspaces/" + wsId + "/collections"), token, "{\"name\":\"Auth API\"}", 201)
                .get("id").asText();
        String tests = "{\"assertions\":[{\"id\":\"a1\",\"enabled\":true,\"source\":\"status\",\"path\":\"\",\"op\":\"eq\",\"value\":\"200\"}],"
                + "\"captures\":[{\"id\":\"c1\",\"enabled\":true,\"source\":\"body\",\"path\":\"token\",\"variable\":\"token\",\"scope\":\"environment\"}]}";

        // A request without tests reports empty lists, not null
        JsonNode plain = call(post("/api/collections/" + colId + "/requests"), token, "{\"name\":\"Plain\",\"method\":\"GET\"}", 201);
        assertThat(plain.get("tests").get("assertions")).isEmpty();
        assertThat(plain.get("tests").get("captures")).isEmpty();

        // Create with tests, update other fields (tests stay), then update tests
        JsonNode created = call(post("/api/collections/" + colId + "/requests"), token,
                "{\"name\":\"Login\",\"method\":\"POST\",\"url\":\"/login\",\"tests\":" + tests + "}", 201);
        String id = created.get("id").asText();
        assertThat(created.get("tests").get("captures").get(0).get("variable").asText()).isEqualTo("token");
        JsonNode renamed = call(put("/api/requests/" + id), token, "{\"name\":\"Sign in\"}", 200);
        assertThat(renamed.get("tests").get("assertions")).hasSize(1);
        call(put("/api/requests/" + id), token, "{\"tests\":[]}", 400);

        // Duplicate copies them
        JsonNode copy = call(post("/api/requests/" + id + "/duplicate"), token, null, 201);
        assertThat(copy.get("tests").get("assertions").get(0).get("op").asText()).isEqualTo("eq");

        // Export -> import keeps them; requests without tests export none
        JsonNode exported = call(get("/api/collections/" + colId + "/export"), token, null, 200);
        String importedId = call(post("/api/workspaces/" + wsId + "/collections/import"), token, exported.toString(), 201)
                .get("id").asText();
        JsonNode imported = call(get("/api/collections/" + importedId), token, null, 200).get("requests");
        assertThat(imported.get(idx(imported, "Sign in")).get("tests").get("captures")).hasSize(1);
        assertThat(imported.get(idx(imported, "Plain")).get("tests").get("assertions")).isEmpty();
        for (JsonNode item : exported.get("items")) {
            if (item.get("name").asText().equals("Plain")) assertThat(item.has("tests")).isFalse();
        }

        // Public docs never include tests
        JsonNode share = call(post("/api/collections/" + colId + "/shares"), token, "{}", 201);
        JsonNode docs = call(get("/api/public/docs/" + share.get("token").asText()), null, null, 200);
        assertThat(docs.get("detail").get("requests")).isNotEmpty();
        for (JsonNode r : docs.get("detail").get("requests")) assertThat(r.path("tests").isMissingNode() || r.path("tests").isNull()).isTrue();

        // Restore point: tests come back as they were
        String snap = call(post("/api/collections/" + colId + "/snapshots"), token, "{\"label\":\"before\"}", 201).get("id").asText();
        call(put("/api/requests/" + id), token, "{\"tests\":{\"assertions\":[],\"captures\":[]}}", 200);
        call(post("/api/collections/" + colId + "/snapshots/" + snap + "/restore"), token, null, 200);
        assertThat(call(get("/api/requests/" + id), token, null, 200).get("tests").get("assertions")).hasSize(1);

        // A restore point saved before tests existed (no "tests" in it) leaves current tests alone
        jdbc.update("UPDATE collection_snapshots SET data = REPLACE(data, '\"tests\":', '\"oldField\":') WHERE id = ?", UUID.fromString(snap));
        call(put("/api/requests/" + id), token, "{\"tests\":" + tests.replace("\"200\"", "\"201\"") + "}", 200);
        call(post("/api/collections/" + colId + "/snapshots/" + snap + "/restore"), token, null, 200);
        assertThat(call(get("/api/requests/" + id), token, null, 200).get("tests").get("assertions").get(0).get("value").asText())
                .isEqualTo("201");
    }

    private static int idx(JsonNode requests, String name) {
        for (int i = 0; i < requests.size(); i++) if (requests.get(i).get("name").asText().equals(name)) return i;
        throw new AssertionError("no request " + name);
    }

    @Test
    void registrationValidatesInput() throws Exception {
        call(post("/api/auth/register"), null, "{\"name\":\"\",\"email\":\"bad\",\"password\":\"123\"}", 400);
    }

    private String register(String name, String email) throws Exception {
        JsonNode res = call(post("/api/auth/register"), null,
                "{\"name\":\"" + name + "\",\"email\":\"" + email + "\",\"password\":\"password123\"}", 201);
        return res.get("token").asText();
    }

    @Test
    void commentsOnRequestsAndDocumentsFollowWorkspaceAccess() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String owner = register("Cleo", "cleo-" + suffix + "@example.com");
        String viewerEmail = "vic-" + suffix + "@example.com";
        String viewer = register("Vic", viewerEmail);
        String stranger = register("Sam", "sam-" + suffix + "@example.com");
        String wsId = call(post("/api/workspaces"), owner, "{\"name\":\"Comments WS\"}", 201).get("id").asText();
        call(post("/api/workspaces/" + wsId + "/members"), owner, "{\"email\":\"" + viewerEmail + "\",\"role\":\"VIEWER\"}", 200);
        String colId = call(post("/api/workspaces/" + wsId + "/collections"), owner, "{\"name\":\"API\"}", 201).get("id").asText();
        String reqId = call(post("/api/collections/" + colId + "/requests"), owner, "{\"name\":\"List\",\"method\":\"GET\"}", 201)
                .get("id").asText();
        String pageId = call(post("/api/collections/" + colId + "/pages"), owner, "{\"name\":\"Guide\"}", 201).get("id").asText();

        // Viewers can comment; text is trimmed; authors are named
        JsonNode mine = call(post("/api/requests/" + reqId + "/comments"), viewer, "{\"body\":\"  Is this paged?  \"}", 201);
        assertThat(mine.get("body").asText()).isEqualTo("Is this paged?");
        assertThat(mine.get("authorName").asText()).isEqualTo("Vic");
        call(post("/api/requests/" + reqId + "/comments"), owner, "{\"body\":\"Yes, 50 per page\"}", 201);
        call(post("/api/pages/" + pageId + "/comments"), owner, "{\"body\":\"Needs a diagram\"}", 201);
        call(post("/api/requests/" + reqId + "/comments"), viewer, "{\"body\":\"   \"}", 400);
        call(post("/api/requests/" + reqId + "/comments"), viewer, "{\"body\":\"" + "x".repeat(4001) + "\"}", 400);

        JsonNode thread = call(get("/api/requests/" + reqId + "/comments"), viewer, null, 200);
        assertThat(thread).hasSize(2);
        assertThat(thread.get(1).get("authorName").asText()).isEqualTo("Cleo");
        assertThat(call(get("/api/pages/" + pageId + "/comments"), viewer, null, 200)).hasSize(1);

        // Outsiders see nothing
        call(get("/api/requests/" + reqId + "/comments"), stranger, null, 404);
        call(post("/api/pages/" + pageId + "/comments"), stranger, "{\"body\":\"hi\"}", 404);

        // Only the author (or an admin) can delete
        call(delete("/api/comments/" + thread.get(1).get("id").asText()), viewer, null, 403);
        call(delete("/api/comments/" + mine.get("id").asText()), viewer, null, 204);
        call(delete("/api/comments/" + thread.get(1).get("id").asText()), owner, null, 204);
        assertThat(call(get("/api/requests/" + reqId + "/comments"), owner, null, 200)).isEmpty();

        // Comments are not part of public docs; deleting the document removes its comments
        String share = call(post("/api/collections/" + colId + "/shares"), owner, "{}", 201).get("token").asText();
        assertThat(call(get("/api/public/docs/" + share), null, null, 200).toString()).doesNotContain("Needs a diagram");
        call(delete("/api/pages/" + pageId), owner, null, 204);
        call(get("/api/pages/" + pageId + "/comments"), owner, null, 404);
    }

    @Test
    void mockServerAnswersWithSavedExamplesWhileTheShareIsActive() throws Exception {
        String token = register("Mia", "mia-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        String wsId = call(post("/api/workspaces"), token, "{\"name\":\"Mock WS\"}", 201).get("id").asText();
        String colId = call(post("/api/workspaces/" + wsId + "/collections"), token, "{\"name\":\"Shop\"}", 201)
                .get("id").asText();
        String userId = call(post("/api/collections/" + colId + "/requests"), token,
                "{\"name\":\"Get user\",\"method\":\"GET\",\"url\":\"{{baseUrl}}/users/:id?x=1\"}", 201).get("id").asText();
        call(put("/api/requests/" + userId), token, "{\"examples\":["
                + "{\"id\":\"e1\",\"name\":\"OK\",\"status\":200,\"body\":\"{\\\"id\\\":1}\",\"createdAt\":\"2026-01-01T00:00:00Z\"},"
                + "{\"id\":\"e2\",\"name\":\"Missing\",\"status\":404,\"body\":\"<b>nope</b>\",\"contentType\":\"text/html\",\"createdAt\":\"2026-01-01T00:00:00Z\"}]}", 200);
        // A more specific literal route wins over the :id one
        String meId = call(post("/api/collections/" + colId + "/requests"), token,
                "{\"name\":\"Me\",\"method\":\"GET\",\"url\":\"https://api.shop.test/users/me\"}", 201).get("id").asText();
        call(put("/api/requests/" + meId), token, "{\"examples\":[{\"id\":\"e3\",\"name\":\"Me\",\"status\":200,\"body\":\"me\",\"createdAt\":\"2026-01-01T00:00:00Z\"}]}", 200);
        call(post("/api/collections/" + colId + "/requests"), token,
                "{\"name\":\"Create\",\"method\":\"POST\",\"url\":\"/users\"}", 201);

        String share = call(post("/api/collections/" + colId + "/shares"), token, "{}", 201).get("token").asText();
        String base = "/api/public/mock/" + share;

        // Default example, JSON content type guessed, safety headers set
        var ok = mvc.perform(get(base + "/users/42")).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(ok.getContentAsString()).isEqualTo("{\"id\":1}");
        assertThat(ok.getContentType()).startsWith("application/json");
        assertThat(ok.getHeader("Content-Security-Policy")).contains("sandbox");
        // Pick an example by status or name
        var missing = mvc.perform(get(base + "/users/42").header("X-Mock-Status", "404")).andExpect(status().isNotFound()).andReturn().getResponse();
        assertThat(missing.getContentAsString()).isEqualTo("<b>nope</b>");
        mvc.perform(get(base + "/users/42").header("X-Mock-Example", "missing")).andExpect(status().isNotFound());
        assertThat(mvc.perform(get(base + "/users/me")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).isEqualTo("me");
        // No CSRF header needed (any client may call it); no examples → 501; unknown route → 404
        mvc.perform(post(base + "/users")).andExpect(status().is(501));
        mvc.perform(delete(base + "/users/42")).andExpect(status().isNotFound());
        mvc.perform(get(base + "/nothing/here")).andExpect(status().isNotFound());
        mvc.perform(get("/api/public/mock/not-a-token/users/1")).andExpect(status().isNotFound());

        // Turning the share off turns the mock off
        String shareId = call(get("/api/collections/" + colId + "/shares"), token, null, 200).get(0).get("id").asText();
        call(delete("/api/shares/" + shareId), token, null, 204);
        mvc.perform(get(base + "/users/42")).andExpect(status().isNotFound());
    }

    private JsonNode call(MockHttpServletRequestBuilder builder, String token, String body, int expectedStatus)
            throws Exception {
        builder.header("X-MagiDoc-Client", "test"); // the web app sends this on every request (CSRF guard)
        if (token != null) builder.header("Authorization", "Bearer " + token);
        if (body != null) builder.contentType(MediaType.APPLICATION_JSON).content(body);
        String response = mvc.perform(builder).andExpect(status().is(expectedStatus))
                .andReturn().getResponse().getContentAsString();
        return response.isBlank() ? mapper.createObjectNode() : mapper.readTree(response);
    }
}
