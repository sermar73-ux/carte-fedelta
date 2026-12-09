package it.sergio.carte

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Calendar

/** I dati che la pagina manda al telefono: carte, negozi ricordati, buoni con scadenza. */
object Dati {
    private const val PREFS = "carte"
    fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun salva(c: Context, json: String) = prefs(c).edit().putString("dati", json).apply()
    fun leggi(c: Context): JSONObject? =
        prefs(c).getString("dati", null)?.let { try { JSONObject(it) } catch (e: Exception) { null } }

    data class Carta(val id: String, val nome: String, val carta: String, val titolare: String, val colore: Int, val testo: Int, val punti: Long)

    fun carte(o: JSONObject?): List<Carta> {
        val arr = o?.optJSONArray("carte") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val x = arr.optJSONObject(i) ?: return@mapNotNull null
            Carta(x.optString("id"), x.optString("nome"), x.optString("carta"), x.optString("titolare"),
                colore(x.optString("colore"), Color.DKGRAY), colore(x.optString("testo"), Color.WHITE), x.optLong("punti"))
        }
    }

    private fun colore(s: String, def: Int) = try { Color.parseColor(s) } catch (e: Exception) { def }
}

object Notifiche {
    const val ARRIVO = "arrivo"
    const val PROMEMORIA = "promemoria"

    fun permesse(c: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 &&
            c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return false
        return NotificationManagerCompat.from(c).areNotificationsEnabled()
    }

    private fun canali(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(ARRIVO, "Carta del negozio dove sei", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(PROMEMORIA, "Buoni in scadenza e promemoria", NotificationManager.IMPORTANCE_DEFAULT))
    }

    /** Il tocco sulla notifica apre la carta (o il buono) giusta: carte://apri?id=…&b=… */
    fun mostra(c: Context, canale: String, id: Int, titolo: String, testo: String, cartaId: String?, buonoId: String? = null, colore: Int = 0xFF0E5E50.toInt()) {
        if (!permesse(c)) return
        canali(c)
        val uri = if (cartaId == null) null
        else Uri.parse("carte://apri?id=" + Uri.encode(cartaId) + (buonoId?.let { "&b=" + Uri.encode(it) } ?: ""))
        val apri = PendingIntent.getActivity(
            c, id,
            Intent(c, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(uri)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val n = NotificationCompat.Builder(c, canale)
            .setSmallIcon(R.drawable.ic_notifica)
            .setColor(colore)
            .setContentTitle(titolo)
            .setContentText(testo)
            .setStyle(NotificationCompat.BigTextStyle().bigText(testo))
            .setContentIntent(apri)
            .setAutoCancel(true)
            .setCategory(if (canale == ARRIVO) NotificationCompat.CATEGORY_RECOMMENDATION else NotificationCompat.CATEGORY_REMINDER)
            .build()
        try { NotificationManagerCompat.from(c).notify(id, n) } catch (e: SecurityException) { }
    }
}

/** Avviso all'arrivo: un recinto virtuale attorno a ogni negozio dove hai già usato una carta. */
object Arrivo {
    private const val RAGGIO = 120f            // metri
    private const val RAGGIO_INGRESSO = 150f   // carte da avere già all'ingresso: l'avviso parte nel parcheggio
    private const val SOSTA = 45_000           // ms dentro il negozio prima dell'avviso: chi passa davanti in auto non lo riceve
    private const val MAX = 95                 // Android ne permette 100 per app
    private const val PAUSA = 3 * 3600_000L    // la stessa carta al massimo ogni 3 ore

    fun posizione(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    fun sempre(c: Context) = Build.VERSION.SDK_INT < 29 ||
        c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED

    private fun intento(c: Context) = PendingIntent.getBroadcast(
        c, 7, Intent(c, ArrivoReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
    )

    /** Ricrea i recinti se negozi o impostazione sono cambiati (o sempre, dopo un riavvio). */
    @SuppressLint("MissingPermission")
    fun aggiorna(c: Context, forza: Boolean = false) {
        val o = Dati.leggi(c)
        val attivo = o?.optBoolean("arrivo") == true && posizione(c)
        data class Recinto(val id: String, val lat: Double, val lon: Double, val ingresso: Boolean)
        val luoghi = mutableListOf<Recinto>()
        if (attivo) {
            val arr = o!!.optJSONArray("carte")
            val tutte = (0 until (arr?.length() ?: 0)).mapNotNull { arr!!.optJSONObject(it) }.sortedByDescending { it.optLong("punti") }
            for (x in tutte) {
                val ls = x.optJSONArray("luoghi") ?: continue
                for (i in 0 until ls.length()) {
                    val l = ls.optJSONObject(i) ?: continue
                    if (luoghi.size < MAX) luoghi += Recinto(x.optString("id") + "#" + i, l.optDouble("lat"), l.optDouble("lon"), x.optBoolean("ingresso"))
                }
            }
        }
        val firma = luoghi.joinToString("|") { "${it.id}:${it.lat}:${it.lon}:${it.ingresso}" } + sempre(c)
        val p = Dati.prefs(c)
        if (!forza && p.getString("recinti", null) == firma) return
        val client = LocationServices.getGeofencingClient(c)
        client.removeGeofences(intento(c)).addOnCompleteListener {
            if (luoghi.isEmpty()) { p.edit().putString("recinti", firma).apply(); return@addOnCompleteListener }
            val req = GeofencingRequest.Builder()
                .setInitialTrigger(0)
                .addGeofences(luoghi.map { r ->
                    val b = Geofence.Builder().setRequestId(r.id).setExpirationDuration(Geofence.NEVER_EXPIRE)
                    // «Mi serve appena entro»: avviso all'arrivo; le altre aspettano la sosta nel negozio
                    if (r.ingresso) b.setCircularRegion(r.lat, r.lon, RAGGIO_INGRESSO).setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                    else b.setCircularRegion(r.lat, r.lon, RAGGIO).setTransitionTypes(Geofence.GEOFENCE_TRANSITION_DWELL).setLoiteringDelay(SOSTA)
                    b.build()
                }).build()
            try {
                client.addGeofences(req, intento(c))
                    .addOnSuccessListener { p.edit().putString("recinti", firma).apply() }
                    .addOnFailureListener { p.edit().remove("recinti").apply() }
            } catch (e: SecurityException) { p.edit().remove("recinti").apply() }
        }
    }

    fun arrivato(c: Context, idCarte: List<String>) {
        val carte = Dati.carte(Dati.leggi(c)).filter { it.id in idCarte }.sortedByDescending { it.punti }
        val prima = carte.firstOrNull() ?: return
        val p = Dati.prefs(c)
        val ora = System.currentTimeMillis()
        if (ora - p.getLong("avvisata_" + prima.id, 0) < PAUSA) return
        p.edit().putLong("avvisata_" + prima.id, ora).apply()
        val altre = carte.drop(1).map { it.titolare.ifBlank { it.nome } }
        val chi = if (prima.titolare.isNotBlank()) " di ${prima.titolare}" else ""
        Notifiche.mostra(
            c, Notifiche.ARRIVO, 100, "Sei da ${prima.nome}",
            "Tocca per mostrare la carta ${prima.carta.ifBlank { prima.nome }}$chi" +
                (if (altre.isNotEmpty()) " (anche: ${altre.joinToString(", ")})" else "") + ".",
            prima.id, null, prima.colore
        )
    }
}

class ArrivoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ev = GeofencingEvent.fromIntent(intent) ?: return
        if (ev.hasError()) return
        if (ev.geofenceTransition != Geofence.GEOFENCE_TRANSITION_DWELL && ev.geofenceTransition != Geofence.GEOFENCE_TRANSITION_ENTER) return
        val ids = ev.triggeringGeofences?.map { it.requestId.substringBefore('#') }?.distinct() ?: return
        Arrivo.arrivato(context, ids)
    }
}

/** Ogni mattina verso le 9: buoni che scadono e promemoria della copia. */
object Promemoria {
    private const val ORA = 9

    fun programma(c: Context) {
        val am = c.getSystemService(AlarmManager::class.java)
        val pi = PendingIntent.getBroadcast(
            c, 0, Intent(c, PromemoriaReceiver::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val prossima = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, ORA); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        am.setInexactRepeating(AlarmManager.RTC_WAKEUP, prossima.timeInMillis, AlarmManager.INTERVAL_DAY, pi)
    }

    private fun quando(d: Long) = when (d) { 0L -> "oggi"; 1L -> "domani"; else -> "tra $d giorni" }

    fun controlla(c: Context) {
        val p = Dati.prefs(c)
        val oggi = LocalDate.now()
        if (p.getString("controllo", "") == oggi.toString()) return
        p.edit().putString("controllo", oggi.toString()).apply()
        val o = Dati.leggi(c) ?: return
        val arr = o.optJSONArray("carte") ?: return
        // Buoni: avviso 3 giorni prima, il giorno prima e il giorno stesso
        val buoni = mutableListOf<Triple<Long, JSONObject, JSONObject>>()
        for (i in 0 until arr.length()) {
            val carta = arr.optJSONObject(i) ?: continue
            val bs = carta.optJSONArray("buoni") ?: continue
            for (j in 0 until bs.length()) {
                val b = bs.optJSONObject(j) ?: continue
                val d = try { ChronoUnit.DAYS.between(oggi, LocalDate.parse(b.optString("scadenza"))) } catch (e: Exception) { continue }
                if (d == 0L || d == 1L || d == 3L) buoni += Triple(d, carta, b)
            }
        }
        buoni.sortBy { it.first }
        if (buoni.size == 1) {
            val (d, carta, b) = buoni[0]
            Notifiche.mostra(c, Notifiche.PROMEMORIA, 200, "Buono ${carta.optString("nome")}: scade ${quando(d)}",
                "${b.optString("nome")}. Tocca per vederlo e usarlo in tempo.", carta.optString("id"), b.optString("id"))
        } else if (buoni.isNotEmpty()) {
            Notifiche.mostra(c, Notifiche.PROMEMORIA, 200, "${buoni.size} buoni stanno per scadere",
                buoni.take(4).joinToString("\n") { (d, carta, b) -> "${carta.optString("nome")}: ${b.optString("nome")} (${quando(d)})" },
                null)
        }
        // Copia delle carte: al massimo un promemoria a settimana
        if (o.optBoolean("copiaDaFare") && System.currentTimeMillis() - p.getLong("avvisoCopia", 0) > 7 * 86_400_000L) {
            p.edit().putLong("avvisoCopia", System.currentTimeMillis()).apply()
            Notifiche.mostra(c, Notifiche.PROMEMORIA, 201, "Salva una copia delle tue carte",
                "Le carte stanno solo in questo telefono. Apri l'app e tocca «Salva una copia»: se cambi telefono non perdi niente.", null)
        }
    }
}

class PromemoriaReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Promemoria.controlla(context)
}

/** Dopo un riavvio o un aggiornamento dell'app Android cancella recinti e sveglie: si rimettono qui. */
class AvvioReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        Promemoria.programma(context)
        Arrivo.aggiorna(context, forza = true)
    }
}
