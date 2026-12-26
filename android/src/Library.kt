package io.github.overblue026.stagelyrics

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.io.ByteArrayOutputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

class Library(context: Context) {
    private val root=File(context.filesDir,"Library").apply { mkdirs() }
    private val index=File(root,"shows.json")
    private val backup=File(root,"shows.json.prev")
    private val pattern=Regex("[0-9a-f]{64}")
    private fun atomic(file:File, text:String) {
        val temp=File(root,file.name+".part")
        temp.outputStream().use { it.write(text.toByteArray());it.fd.sync() }
        check(temp.renameTo(file)) { "曲单保存失败" }
    }
    fun run(d:JSONObject):Any? {
        when (d.getString("act")){
            "load" -> return (if(d.optBoolean("previous"))backup else index).takeIf{it.exists()}?.readText()
            "save" -> {
                if(index.exists()&&!d.optBoolean("recover"))atomic(backup,index.readText())
                atomic(index,d.getString("text"))
                return null
            }
            "prune" -> {
                val list=d.getJSONArray("keep")
                val keep=(0 until list.length()).map { list.getString(it) }.toSet()
                var size=0L
                root.listFiles()?.filter { pattern.matches(it.name)&&it.name !in keep }?.forEach {
                    val n=it.length()
                    if(it.delete())size+=n
                }
                return size
            }
        }
        val id=d.getString("id")
        require(pattern.matches(id))
        val file=File(root,id)
        when(d.getString("act")){
            "has" -> return file.exists() && file.length()==d.getLong("size")
            "read" -> return RandomAccessFile(file,"r").use {
                it.seek(d.getLong("pos"))
                val b=ByteArray(384*1024)
                Base64.encodeToString(b,0,it.read(b).coerceAtLeast(0),Base64.NO_WRAP)
            }
            "put" -> {
                val tmp=File(root,id+".part")
                val pos=d.getLong("pos")
                java.io.FileOutputStream(tmp,pos>0).use {
                    require(tmp.length()==pos)
                    it.write(Base64.decode(d.getString("bytes"),Base64.DEFAULT))
                }
                if(d.optBoolean("last"))check(tmp.renameTo(file))
                return null
            }
            else -> error("未知曲库操作")
        }
    }
    fun lookup(address:String):String {
        var url=URL(address)
        val hosts=setOf("api.amllhub.bikonoo.com","lrclib.net","itunes.apple.com")
        repeat(5){
            require(url.protocol=="https" && url.userInfo==null && url.port==-1 && (url.host in hosts ||url.host.endsWith(".mzstatic.com")))
            val c=url.openConnection() as HttpsURLConnection
            try{
                c.instanceFollowRedirects=false
                c.connectTimeout=8000
                c.readTimeout=10000
                c.setRequestProperty("User-Agent","StageLyrics/2.1 (https://github.com/overblue026/stage-lyrics)")
                if(c.responseCode in 300..399){url=URL(url,c.getHeaderField("Location"));return@repeat}
                require(c.responseCode in 200..299){"曲库服务暂时不可用"}
                val out=ByteArrayOutputStream()
                c.inputStream.use {
                    val b=ByteArray(16384)
                    while(true){
                        val n=it.read(b)
                        if(n<0)break
                        require(out.size()+n<=12*1024*1024)
                        out.write(b,0,n)
                    }
                }
                return Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)
            }finally{c.disconnect()}
        }
        error("重定向过多")
    }
}
