package io.github.overblue026.stagelyrics

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.SystemClock
import android.view.Surface
import org.json.JSONObject
import java.io.BufferedInputStream
import java.nio.ByteBuffer

// All codec and EGL calls execute on one dedicated looper. Absolute timestamps
// come from frame and PCM sample indices so slow hardware never changes pitch or timing.
class Encoder(private val plan: JSONObject, private val files: Files) {
    val width = plan.getInt("width")
    val height = plan.getInt("height")
    val fps = plan.getInt("fps")
    val count = plan.getInt("count")
    private val mp4 = plan.getString("format") == "mp4"
    private val mime = if (mp4) MediaFormat.MIMETYPE_VIDEO_AVC else MediaFormat.MIMETYPE_VIDEO_VP8
    private var video: MediaCodec? = null
    private var audio: MediaCodec? = null
    private var surface: Surface? = null
    private var mux: MediaMuxer? = null
    private var input: BufferedInputStream? = null
    private var started = false
    private var videoIndex = -1
    private var audioIndex = -1
    private val buffer = ByteArray(4096)
    private var bytes = 0L
    private var audioSent = false
    private var audioDone = false
    private var videoDone = false
    private data class Sample(val track: Int, val data: ByteBuffer, val info: MediaCodec.BufferInfo)
    private val pending = ArrayList<Sample>()
    private var written = 0

    companion object {
        fun choose(w: Int, h: Int, rate: Int, type: String): MediaCodecInfo? {
            if (w !in 128..4096 || h !in 128..4096 || w*h > 4096*2160 || rate !in 1..60) return null
            return MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { info ->
                info.isEncoder && info.supportedTypes.any { it.equals(type, true) } && runCatching {
                    val caps = info.getCapabilitiesForType(type)
                    caps.colorFormats.contains(MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface) &&
                        caps.videoCapabilities.areSizeAndRateSupported(w,h,rate.toDouble())
                }.getOrDefault(false)
            }.maxByOrNull { if (it.isHardwareAccelerated) 1 else 0 }
        }
        fun capable(d: JSONObject) = choose(d.getInt("width"), d.getInt("height"), d.getInt("fps"),
            if (d.optString("format") == "mp4") MediaFormat.MIMETYPE_VIDEO_AVC else MediaFormat.MIMETYPE_VIDEO_VP8) != null
    }

    fun open(): Surface {
        val info = choose(width, height, fps, mime) ?: error("本机不支持此分辨率和帧率，请降低规格")
        val bitrate = info.getCapabilitiesForType(mime).videoCapabilities.bitrateRange.clamp(plan.getInt("bitrate"))
        val vf = MediaFormat.createVideoFormat(mime, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
            setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
        }
        mux = MediaMuxer(files.video.path, if (mp4) MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4
            else MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM)
        if (files.audio.length() > 0) {
            input = files.audio.inputStream().buffered()
            val type = if (mp4) MediaFormat.MIMETYPE_AUDIO_AAC else MediaFormat.MIMETYPE_AUDIO_OPUS
            val af = MediaFormat.createAudioFormat(type, 48000, 2).apply {
                setInteger(MediaFormat.KEY_BIT_RATE, 192000)
                if (mp4) setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            }
            audio = MediaCodec.createEncoderByType(type)
            audio!!.configure(af, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            audio!!.start()
        } else audioDone = true
        video = MediaCodec.createByCodecName(info.name)
        video!!.configure(vf, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        surface = video!!.createInputSurface()
        video!!.start()
        return surface!!
    }

    private fun drain(codec: MediaCodec, sound: Boolean, timeout: Long = 0L) {
        val info = MediaCodec.BufferInfo()
        var wait = timeout
        while (true) {
            val index = codec.dequeueOutputBuffer(info, wait)
            wait = 0
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) return
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val id = mux!!.addTrack(codec.outputFormat)
                if (sound) audioIndex = id else videoIndex = id
                if (videoIndex >= 0 && (audio == null || audioIndex >= 0)) {
                    mux!!.start()
                    started = true
                    pending.forEach { mux!!.writeSampleData(it.track, it.data, it.info) }
                    pending.clear()
                }
                continue
            }
            if (index < 0) continue
            try {
                if (info.size > 0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                    val data = codec.getOutputBuffer(index)!!
                    val track = if (sound) audioIndex else videoIndex
                    if (!sound) written++
                    // Hardware AAC encoders can produce a preroll packet.
                    if (info.presentationTimeUs >= 0) {
                        if (started) mux!!.writeSampleData(track, data, info)
                        else {
                            check(pending.size < 180) { "编码器迟迟未提供音视频格式" }
                            data.position(info.offset)
                            data.limit(info.offset+info.size)
                            val copy = ByteBuffer.allocateDirect(info.size)
                            copy.put(data)
                            copy.flip()
                            val stamp = MediaCodec.BufferInfo().apply { set(0, info.size, info.presentationTimeUs, info.flags) }
                            pending.add(Sample(track,copy,stamp))
                        }
                    }
                }
                if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                    if (sound) audioDone = true else videoDone = true
                    return
                }
            } finally { codec.releaseOutputBuffer(index, false) }
        }
    }

    private fun sound(untilBytes: Long) {
        val codec = audio ?: return
        while (!audioSent && bytes < untilBytes) {
            val i = codec.dequeueInputBuffer(2000L)
            if (i < 0) { drain(codec, true); return }
            val dst = codec.getInputBuffer(i)!!
            dst.clear()
            val n = input!!.read(buffer, 0, minOf(buffer.size,dst.remaining()))
            audioSent = n < 0
            if (!audioSent) dst.put(buffer,0,n)
            codec.queueInputBuffer(i,0,maxOf(n,0),bytes*1000000L/192000L,
                if (audioSent) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
            if (n > 0) bytes += n
            drain(codec, true)
        }
    }
    fun advance(index: Int) {
        sound((index+1L)*192000L/fps)
        drain(video!!,false)
    }
    fun finish() {
        video!!.signalEndOfInputStream()
        val deadline = SystemClock.elapsedRealtime()+30000
        while (!audioDone || !videoDone) {
            check(SystemClock.elapsedRealtime() < deadline) { "封装编码超时" }
            if (!audioDone) { sound(Long.MAX_VALUE); if (!audioDone) drain(audio!!,true,5000) }
            if (!videoDone) drain(video!!,false,5000)
        }
        check(started && written == count) { "设备丢失了视频帧，请尝试较低的帧率或分辨率" }
        mux!!.stop()
        started = false
        mux!!.release()
        mux = null
    }
    fun release() {
        input?.close()
        listOfNotNull(audio, video).forEach { codec ->
            runCatching { codec.stop() }
            runCatching { codec.release() }
        }
        surface?.release()
        if (started) runCatching { mux?.stop() }
        runCatching { mux?.release() }
    }
}
