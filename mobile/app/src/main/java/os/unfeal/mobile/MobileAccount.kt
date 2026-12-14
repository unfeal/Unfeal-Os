package os.unfeal.mobile

import android.content.SharedPreferences
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

internal class MobileAccount(private val storage: SharedPreferences) {
    companion object {
        const val SESSION_MILLIS = 60 * 60 * 1000L
    }

    val registered get() = storage.contains("hash")

    fun remainingMillis(): Long =
        (storage.getLong("expires", 0) - System.currentTimeMillis())
            .takeIf { it in 1..SESSION_MILLIS } ?: 0

    fun authenticate(name: String, password: CharArray) {
        try {
            require(name.isNotBlank() && name.length <= 64 && password.size in 8..256) {
                "Gib einen Namen und ein Passwort mit 8 bis 256 Zeichen ein."
            }
            val changes = storage.edit()
            if (registered) {
                val salt = Base64.decode(storage.getString("salt", ""), Base64.NO_WRAP)
                val expected = Base64.decode(storage.getString("hash", ""), Base64.NO_WRAP)
                require(MessageDigest.isEqual(expected, derive(password, salt)) && name == storage.getString("name", null)) {
                    "Name oder Passwort stimmt nicht."
                }
            } else {
                val salt = ByteArray(32).also { SecureRandom().nextBytes(it) }
                changes.putString("name", name)
                    .putString("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
                    .putString("hash", Base64.encodeToString(derive(password, salt), Base64.NO_WRAP))
            }
            check(changes.putLong("expires", System.currentTimeMillis() + SESSION_MILLIS).commit()) {
                "Die Sitzung konnte nicht gespeichert werden."
            }
        } finally {
            password.fill('\u0000')
        }
    }

    fun logout() {
        storage.edit().remove("expires").apply()
    }

    private fun derive(password: CharArray, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(password, salt, 1_300_000, 256)
        return try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }
}
