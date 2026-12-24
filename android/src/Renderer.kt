package io.github.overblue026.stagelyrics

import android.graphics.SurfaceTexture
import android.opengl.EGL14 as EGL
import android.opengl.EGLExt
import android.opengl.GLES11Ext.GL_TEXTURE_EXTERNAL_OES
import android.opengl.GLES20 as GL
import android.os.Handler
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The input is an app-owned virtual presentation. No screen capture, bitmap
 * download, or capture permission. Read back one guard pixel, never the frame. */
class Renderer(val encoder: Encoder, private val handler: Handler,
    private val reply: (Int, Throwable?) -> Unit) {
    private val w = encoder.width
    private val h = encoder.height
    private var display = EGL.EGL_NO_DISPLAY
    private var context = EGL.EGL_NO_CONTEXT
    private var window = EGL.EGL_NO_SURFACE
    private var program = 0
    private var tex = IntArray(1)
    private var texImage: SurfaceTexture? = null
    private var producer: Surface? = null
    private val matrix = FloatArray(16)
    private val pixel = ByteBuffer.allocateDirect(4)
    private val vertices = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply {
        put(floatArrayOf(-1f,-1f, 1f,-1f, -1f,1f, 1f,1f))
        position(0)
    }
    private var sample = 0
    private var transform = 0
    private var pending = -1
    private var received = false
    private var frame = 0
    private var failure: Throwable? = null
    private var closed = false
    private fun shader(type: Int, source: String): Int {
        val s = GL.glCreateShader(type)
        GL.glShaderSource(s, source)
        GL.glCompileShader(s)
        val status = IntArray(1)
        GL.glGetShaderiv(s,GL.GL_COMPILE_STATUS,status,0)
        check(status[0] == GL.GL_TRUE) { GL.glGetShaderInfoLog(s) }
        return s
    }
    fun open(): Surface {
        val destination = encoder.open()
        display = EGL.eglGetDisplay(EGL.EGL_DEFAULT_DISPLAY)
        check(EGL.eglInitialize(display, null, 0, null, 0))
        val configs = arrayOfNulls<android.opengl.EGLConfig>(1)
        val attrs = intArrayOf(EGL.EGL_RENDERABLE_TYPE, EGL.EGL_OPENGL_ES2_BIT,
            EGL.EGL_SURFACE_TYPE,EGL.EGL_WINDOW_BIT,EGL.EGL_RED_SIZE,8,EGL.EGL_GREEN_SIZE,8,
            EGL.EGL_BLUE_SIZE,8,0x3142,1,EGL.EGL_NONE)
        check(EGL.eglChooseConfig(display,attrs,0,configs,0,1,IntArray(1),0) && configs[0]!=null)
        context = EGL.eglCreateContext(display,configs[0],EGL.EGL_NO_CONTEXT,
            intArrayOf(EGL.EGL_CONTEXT_CLIENT_VERSION,2,EGL.EGL_NONE),0)
        window = EGL.eglCreateWindowSurface(display,configs[0],destination,intArrayOf(EGL.EGL_NONE),0)
        check(EGL.eglMakeCurrent(display,window,window,context)) { "图形设备不支持此合成规格" }
        val vs = shader(GL.GL_VERTEX_SHADER, """
            attribute vec2 position;
            uniform vec4 region;
            uniform mat4 matrix;
            varying highp vec2 uv;
            void main(){
              gl_Position=vec4(position,0.0,1.0);
              vec2 st=region.xy+region.zw*(position*0.5+0.5);
              uv=(matrix*vec4(st,0.0,1.0)).xy;
            }
        """)
        val fs = shader(GL.GL_FRAGMENT_SHADER, """#extension GL_OES_EGL_image_external : require
            precision highp float;
            varying highp vec2 uv;
            uniform samplerExternalOES image;
            void main(){gl_FragColor=texture2D(image,uv);}
        """)
        program = GL.glCreateProgram()
        GL.glAttachShader(program,vs)
        GL.glAttachShader(program,fs)
        GL.glLinkProgram(program)
        GL.glDeleteShader(vs)
        GL.glDeleteShader(fs)
        val status = IntArray(1)
        GL.glGetProgramiv(program,GL.GL_LINK_STATUS,status,0)
        check(status[0]==GL.GL_TRUE) { GL.glGetProgramInfoLog(program) }
        GL.glUseProgram(program)
        val loc = GL.glGetAttribLocation(program,"position")
        GL.glEnableVertexAttribArray(loc)
        GL.glVertexAttribPointer(loc,2,GL.GL_FLOAT,false,0,vertices)
        sample = GL.glGetUniformLocation(program,"region")
        transform = GL.glGetUniformLocation(program,"matrix")
        GL.glGenTextures(1,tex,0)
        GL.glBindTexture(GL_TEXTURE_EXTERNAL_OES,tex[0])
        GL.glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL.GL_TEXTURE_MIN_FILTER,GL.GL_LINEAR)
        GL.glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL.GL_TEXTURE_MAG_FILTER,GL.GL_LINEAR)
        GL.glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL.GL_TEXTURE_WRAP_S,GL.GL_CLAMP_TO_EDGE)
        GL.glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL.GL_TEXTURE_WRAP_T,GL.GL_CLAMP_TO_EDGE)
        val stream = SurfaceTexture(tex[0])
        texImage = stream
        stream.setDefaultBufferSize(w,h+4)
        stream.setOnFrameAvailableListener({ t ->
            if (!closed && failure == null) try {
                t.updateTexImage()
                t.getTransformMatrix(matrix)
                GL.glUniformMatrix4fv(transform,1,false,matrix,0)
                received = true
                attempt()
            } catch (e: Throwable) { fail(e) }
        },handler)
        return Surface(stream).also { producer = it }
    }
    private fun fail(e: Throwable) {
        failure = e
        if (pending >= 0) reply(pending,e)
        pending = -1
    }
    fun expect(id: Int, index: Int) {
        failure?.let { reply(id,it); return }
        require(index == frame && pending < 0)
        pending = id
        try { attempt() } catch(e: Throwable) { fail(e) }
    }
    private fun attempt() {
        if (pending < 0 || !received) return
        // Producer and bridge callbacks can arrive in either order.
        received = false
        GL.glViewport(0,0,1,1)
        GL.glUniform4f(sample,.5f,2f/(h+4),0f,0f)
        GL.glDrawArrays(GL.GL_TRIANGLE_STRIP,0,4)
        pixel.clear()
        GL.glReadPixels(0,0,1,1,GL.GL_RGBA,GL.GL_UNSIGNED_BYTE,pixel)
        fun digit(i: Int) = (pixel[i].toInt() and 255) shr 4
        if (digit(0)+16*digit(1)+256*digit(2) != ((frame+1) and 4095)) return
        GL.glViewport(0,0,w,h)
        GL.glUniform4f(sample,0f,4f/(h+4),1f,h.toFloat()/(h+4))
        GL.glDrawArrays(GL.GL_TRIANGLE_STRIP,0,4)
        check(EGLExt.eglPresentationTimeANDROID(display,window,1000000000L*frame/encoder.fps))
        check(EGL.eglSwapBuffers(display,window))
        encoder.advance(frame)
        frame++
        val id = pending
        pending = -1
        reply(id,null)
    }
    fun finish() {
        check(frame == encoder.count)
        encoder.finish()
    }
    fun close() {
        if (closed) return
        closed = true
        if (pending >= 0) fail(IllegalStateException("导出已停止"))
        texImage?.setOnFrameAvailableListener(null)
        producer?.release()
        texImage?.release()
        if (display != EGL.EGL_NO_DISPLAY) {
            if (program != 0) GL.glDeleteProgram(program)
            if (tex[0] != 0) GL.glDeleteTextures(1,tex,0)
            EGL.eglMakeCurrent(display,EGL.EGL_NO_SURFACE,EGL.EGL_NO_SURFACE,EGL.EGL_NO_CONTEXT)
            if (window != EGL.EGL_NO_SURFACE) EGL.eglDestroySurface(display,window)
            if (context != EGL.EGL_NO_CONTEXT) EGL.eglDestroyContext(display,context)
            EGL.eglReleaseThread()
            EGL.eglTerminate(display)
        }
        encoder.release()
    }
}
