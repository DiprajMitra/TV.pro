package tv.pro.player.net

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

/**
 * The app's HTTP client.
 *
 * A single shared `OkHttpClient` for the whole app: the connection pool and
 * the thread pool are expensive to create and are meant to be shared, and
 * every request in the app wants the same timeouts and the same cache
 * behaviour.
 */
open class HttpClient(
    private val client: OkHttpClient,
) {

    /**
     * Fetches a URL as text, failing on a non-2xx status.
     *
     * The status is checked before the body is read so an HTML error page is
     * reported as an HTTP error rather than as a malformed playlist.
     */
    open suspend fun getString(url: String): String = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url)
            .header("User-Agent", USER_AGENT)
            .build()

        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw HttpException("Request failed with status ${response.code}", response.code)
            }
            response.body?.string() ?: ""
        }
    }

    companion object {
        /**
         * The `User-Agent` the app sends.
         *
         * Some providers refuse a request with no `User-Agent` at all, and
         * others serve a different playlist to a bot that looks like one.
         */
        const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13; TV.Pro) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"

        /** The shared instance every part of the app uses. */
        val instance: HttpClient by lazy {
            val client = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .writeTimeout(20, TimeUnit.SECONDS)
                .callTimeout(30, TimeUnit.SECONDS)
                .followRedirects(true)
                .retryOnConnectionFailure(true)
                .build()

            HttpClient(client)
        }
    }
}

/** An HTTP request that came back with a failing status. */
class HttpException(message: String, val code: Int) : Exception(message)
