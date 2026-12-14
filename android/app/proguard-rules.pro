# Keep the serializable models' generated serializers.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**

# kotlinx.serialization keeps the companion object's serializer, which R8
# cannot see is used.
-keepclassmembers class tv.pro.player.** {
    *** Companion;
}
-keepclasseswithmembers class tv.pro.player.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class tv.pro.player.**$$serializer { *; }

# OkHttp references optional platform classes that are not on Android.
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
