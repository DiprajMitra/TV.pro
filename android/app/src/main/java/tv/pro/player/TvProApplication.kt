package tv.pro.player

import android.app.Application

/**
 * The application object.
 *
 * Its only job is to register the proxy bases the app knows about, so that a
 * URL already pointing at one of them is recognised and never wrapped a
 * second time.
 */
class TvProApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        tv.pro.player.net.Proxy.setKnownProxyBases(listOf(tv.pro.player.BuildConfig.PROXY_BASE))
    }
}
