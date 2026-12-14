package os.unfeal.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal object MobileOpenRouter {
    class FreeUnavailable : Exception()
    class RequestFailed(val status: Int) : Exception()

    fun freeReply(key: String, messages: JSONArray): String {
        val recoverable = setOf(402, 404, 429, 502, 503)
        try {
            return reply(key, "openrouter/free", messages, 1024)
        } catch (failure: RequestFailed) {
            if (failure.status !in recoverable) throw failure
            if (failure.status == 402) throw FreeUnavailable()
        }
        val models = request(key, "models").getJSONArray("data")
        val candidates = (0 until models.length()).asSequence().map { models.getJSONObject(it) }
            .filter { model ->
                val price = model.optJSONObject("pricing")
                model.optString("id").endsWith(":free") &&
                    price?.optString("prompt")?.toDoubleOrNull() == 0.0 &&
                    price?.optString("completion")?.toDoubleOrNull() == 0.0 &&
                    model.optJSONObject("architecture")?.optJSONArray("output_modalities").let { modes ->
                        modes != null && (0 until modes.length()).any { modes.optString(it) == "text" }
                    }
            }.map { it.getString("id") }.take(3)
        for (model in candidates) {
            try {
                return reply(key, model, messages, 1024)
            } catch (failure: RequestFailed) {
                if (failure.status !in recoverable) throw failure
                if (failure.status == 402) break
            }
        }
        throw FreeUnavailable()
    }

    fun reply(key: String, model: String, messages: JSONArray, maxTokens: Int): String {
        val body = JSONObject().put("model", model).put("messages", messages).put("max_tokens", maxTokens)
        val response = request(key, "chat/completions", body)
        val choice = response.optJSONArray("choices")?.optJSONObject(0)
        val error = response.optJSONObject("error") ?: choice?.optJSONObject("error")
        if (error != null) throw RequestFailed(error.optInt("code", 502))
        return choice?.optJSONObject("message")?.optString("content").orEmpty()
            .takeIf { it.isNotBlank() } ?: throw RequestFailed(502)
    }

    private fun request(key: String, path: String, body: JSONObject? = null): JSONObject {
        val connection = URL("https://openrouter.ai/api/v1/$path").openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10_000
            connection.readTimeout = 45_000
            connection.setRequestProperty("Authorization", "Bearer $key")
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            if (status !in 200..299) throw RequestFailed(status)
            return connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                val output = StringBuilder()
                val buffer = CharArray(8192)
                while (true) {
                    val count = reader.read(buffer)
                    if (count < 0) break
                    check(output.length + count <= 4_000_000)
                    output.append(buffer, 0, count)
                }
                JSONObject(output.toString())
            }
        } finally {
            connection.disconnect()
        }
    }
}
