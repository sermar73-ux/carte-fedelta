package it.sergio.carte

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.net.Uri

/** Tenendo premuta l'icona dell'app compaiono le carte più usate: un tocco e la carta è aperta. */
object Scorciatoie {
    fun aggiorna(c: Context) {
        val sm = c.getSystemService(ShortcutManager::class.java) ?: return
        val carte = Dati.carte(Dati.leggi(c)).sortedByDescending { it.punti }.take(3)
        val firma = carte.joinToString("|") { "${it.id}:${it.nome}:${it.titolare}:${it.colore}" }
        val p = Dati.prefs(c)
        if (p.getString("scorciatoie", null) == firma) return
        val lista = carte.map { k ->
            val corto = (if (k.titolare.isNotBlank()) "${k.nome} ${k.titolare}" else k.nome).take(24)
            ShortcutInfo.Builder(c, "carta_" + k.id)
                .setShortLabel(corto)
                .setLongLabel(listOf(k.nome, k.carta, k.titolare).filter { it.isNotBlank() }.joinToString(" · ").take(40))
                .setIcon(Icon.createWithAdaptiveBitmap(icona(k)))
                .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse("carte://apri?id=" + Uri.encode(k.id)), c, MainActivity::class.java))
                .build()
        }
        try {
            sm.setDynamicShortcuts(lista)
            p.edit().putString("scorciatoie", firma).apply()
        } catch (e: Exception) { }
    }

    /** Un tondo del colore della tessera con le iniziali del negozio. */
    private fun icona(k: Dati.Carta): Bitmap {
        val s = 216
        val bmp = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888)
        val cv = Canvas(bmp)
        cv.drawColor(k.colore)
        val parole = k.nome.split(Regex("[^\\p{L}\\p{N}&]+")).filter { it.isNotEmpty() }
        val sigla = (if (parole.size > 1) "${parole[0][0]}${parole[1][0]}" else (parole.firstOrNull() ?: "?").take(2)).uppercase()
        val pt = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = k.testo; textSize = s * 0.30f; typeface = Typeface.DEFAULT_BOLD; textAlign = Paint.Align.CENTER
        }
        cv.drawText(sigla, s / 2f, s / 2f - (pt.descent() + pt.ascent()) / 2, pt)
        return bmp
    }
}
