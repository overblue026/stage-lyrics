package io.github.overblue026.stagelyrics

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract as Doc
import android.provider.MediaStore
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

// Capabilities are scoped to the tree picked in this session. Never accept a URI from JS.
class Files(private val context: Context) {
    private val resolver = context.contentResolver
    private val roots = mutableMapOf<String, Uri>()
    private class Write(val uri: Uri, val file: File)
    private val writes = mutableMapOf<String, Write>()
    val audio = File(context.cacheDir, "stage.pcm")
    val video = File(context.cacheDir, "stage.render")
    private var name = ""
    private var mp4 = true
    private data class Node(val uri: Uri, val name: String, val mime: String, val size: Long) {
        val kind get() = if (mime == Doc.Document.MIME_TYPE_DIR) "directory" else "file"
    }
    private val fields = arrayOf(Doc.Document.COLUMN_DOCUMENT_ID, Doc.Document.COLUMN_DISPLAY_NAME,
        Doc.Document.COLUMN_MIME_TYPE, Doc.Document.COLUMN_SIZE)
    private fun query(uri: Uri, tree: Uri, list: Boolean = false): List<Node> {
        val target = if (list) Doc.buildChildDocumentsUriUsingTree(tree, Doc.getDocumentId(uri)) else uri
        return resolver.query(target, fields, null, null, null)!!.use { cursor ->
            val items = mutableListOf<Node>()
            while (cursor.moveToNext()) {
                items.add(Node(Doc.buildDocumentUriUsingTree(tree, cursor.getString(0)), cursor.getString(1),
                    cursor.getString(2), if (cursor.isNull(3)) -1 else cursor.getLong(3)))
            }
            items
        }
    }
    fun add(uri: Uri): JSONObject {
        val token = UUID.randomUUID().toString()
        val root = Doc.buildDocumentUriUsingTree(uri, Doc.getTreeDocumentId(uri))
        roots[token] = root
        return JSONObject().put("root", token).put("name", query(root, root).first().name)
    }
    private fun path(data: JSONObject): Node? {
        val root = roots[data.getString("root")] ?: error("请重新选择演出文件夹")
        val components = data.getJSONArray("path")
        var node = query(root, root).first()
        for (i in 0 until components.length()) {
            val name = components.getString(i)
            require(name.isNotEmpty() && name != ".." && name != "." && !name.contains('/') && !name.contains('\\'))
            val parent = node.uri
            node = query(parent, root, true).firstOrNull { it.name == name } ?: run {
                if (!data.optBoolean("create") || i != components.length()-1) return null
                val type = if (data.optString("kind") == "directory") Doc.Document.MIME_TYPE_DIR
                    else if (name.endsWith(".json")) "application/json" else "application/octet-stream"
                val child = Doc.createDocument(resolver, parent, type, name) ?: error("不能写入此目录")
                query(child, root).first()
            }
        }
        return node
    }
    private fun publish(collection: Uri, directory: String, title: String, type: String, file: File) {
        val info = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, title)
            put(MediaStore.MediaColumns.MIME_TYPE, type)
            put(MediaStore.MediaColumns.RELATIVE_PATH, directory)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(collection, info) ?: error("无法创建目标文件")
        try {
            resolver.openOutputStream(uri, "w")!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            info.clear()
            info.put(MediaStore.MediaColumns.IS_PENDING, 0)
            check(resolver.update(uri, info, null, null) > 0)
        } catch (e: Throwable) {
            resolver.delete(uri, null, null)
            throw e
        }
    }
    fun handle(op: String, d: JSONObject): Any? {
        val token = d.optString("output")
        when (op) {
            "list" -> {
                val uri = path(d)?.uri ?: error("目录不可用")
                val result = JSONArray()
                query(uri, uri, true).forEach { result.put(JSONObject().put("name", it.name).put("kind", it.kind)) }
                return result
            }
            "stat" -> {
                val f = path(d) ?: return null
                require(f.kind == d.getString("kind")) { "目录与文件同名" }
                val size = if (f.size < 0 && f.kind == "file")
                    resolver.openFileDescriptor(f.uri, "r")!!.use { it.statSize } else f.size
                if (f.kind == "file") require(size >= 0) { "请使用本机存储中的素材" }
                return JSONObject().put("size", size).put("mime", f.mime)
            }
            "read" -> {
                val uri = path(d)!!.uri
                return resolver.openInputStream(uri)!!.use { input ->
                    var remaining = d.getLong("pos")
                    while (remaining > 0) {
                        val n = input.skip(remaining)
                        check(n > 0)
                        remaining -= n
                    }
                    val chunk = ByteArray(384 * 1024)
                    val n = input.read(chunk)
                    Base64.encodeToString(chunk, 0, n.coerceAtLeast(0), Base64.NO_WRAP)
                }
            }
            "writing" -> {
                val id = UUID.randomUUID().toString()
                writes[id] = Write(path(d)!!.uri, File.createTempFile("save", ".part", context.cacheDir))
                return id
            }
            "append" -> {
                val file = writes[token]!!.file
                require(d.getLong("pos") == file.length())
                file.appendBytes(Base64.decode(d.getString("data"), Base64.DEFAULT))
            }
            "destination" -> {
                cleanVideo()
                mp4 = d.getString("format") == "mp4"
                name = d.getString("name").replace('/', '_')
                return JSONObject().put("output", "video").put("name", "影片 / Stage Lyrics / $name")
            }
            "pcm" -> audio.appendBytes(Base64.decode(d.getString("bytes"), Base64.DEFAULT))
            "config" -> {
                val json = File(context.cacheDir, "playlist.json")
                json.writeText(d.getString("text"))
                try { publish(MediaStore.Downloads.EXTERNAL_CONTENT_URI, "Download", "playlist.json", "application/json", json) }
                finally { json.delete() }
            }
            "commit", "discard" -> {
                if (token == "video") {
                    if (op == "commit") publish(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "Movies/Stage Lyrics",
                        name, if (mp4) "video/mp4" else "video/webm", video)
                    cleanVideo()
                } else {
                    val write = writes.remove(token) ?: return null
                    try {
                        if (op == "commit") resolver.openOutputStream(write.uri, "wt")!!.use { out ->
                            write.file.inputStream().use { it.copyTo(out) }
                        }
                    } finally { write.file.delete() }
                }
            }
            else -> error("未知操作")
        }
        return null
    }
    fun cleanVideo() { video.delete(); audio.delete() }
    fun close() { cleanVideo(); writes.values.forEach { it.file.delete() }; writes.clear() }
}
