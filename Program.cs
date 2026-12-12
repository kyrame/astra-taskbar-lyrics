using System;
using System.Collections.Generic;
using System.Threading;
using System.Windows;
using System.Windows.Threading;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Diagnostics;
using System.Runtime.Versioning;
[assembly:TargetFramework(".NETFramework,Version=v4.8")]

#pragma warning disable 0649
internal class Options {
    public bool enabled=true,cover=true,scroll=true,avoid=true,hideFull=true;
    public string theme="auto",accentMode="album",accent="#56c5ff",ink="#ffffff",
        font="Microsoft YaHei UI",subtitle="off",mode="karaoke",fps="30",mouse="pass",click="none",monitor="primary";
    public int width=300,gap=8,dx=0,dy=0,fontSize=15,size=32;
}
internal class Part {public int from,to;public double a,b;}
internal class Lyric {
    public string text,tr,rom;
    public double start,end;
    public Part[] parts;
}
internal class Packet {
    public string kind,png,id,title,artist,album;
    public Lyric line;
    public double time,at;
    public bool playing;
}
#pragma warning restore 0649

internal static class Host {
    public static Options O=new Options();
    public static Packet Current;
    public static bool Playing,Visible;
    public static BitmapSource Cover;
    public static Color Tint;
    public static int Version;
    static double baseTime,stamp;
    static readonly Stopwatch clock=Stopwatch.StartNew();
    public static double Now {get{return clock.Elapsed.TotalSeconds;}}
    public static double Time {get{return baseTime+(Playing?Now-stamp:0);}}
    static List<Bar> bars=new List<Bar>();
    static readonly Dictionary<IntPtr,Overlay> views=new Dictionary<IntPtr,Overlay>();
    static Application app;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static readonly DispatcherTimer frames=new DispatcherTimer();
    static volatile bool done;
    static bool diagnostic;
    static double lastLayout;
    public static void Emit(string op){try{Console.WriteLine(op);Console.Out.Flush();}catch{}}
    public static void Action(string op){
        if(op=="hide"){Visible=false;Layout();}
        if(op!="none")Emit(op);
    }
    static void Read(){
        try{
            string raw;
            while(!done&&(raw=Console.ReadLine())!=null){
                if(raw.Length>1500000)continue;
                try{
                    var p=json.Deserialize<Packet>(raw);
                    Options opt=p.kind=="config"?json.Deserialize<Options>(raw):null;
                    app.Dispatcher.Invoke(new Action(()=>Accept(p,opt)));
                }catch{if(diagnostic)Emit("input-error");}
            }
        }catch{}
        if(!done)app.Dispatcher.BeginInvoke(new Action(Exit));
    }
    static void Exit(){done=true;app.Shutdown();}
    static void Accept(Packet p, Options opt){
        switch(p.kind){
            case "quit": Exit();return;
            case "hide": Visible=false;break;
            case "config": O=opt;Version++;break;
            case "art":
                Cover=null;
                if(!String.IsNullOrEmpty(p.png)){
                    try{
                        using(var stream=new MemoryStream(Convert.FromBase64String(p.png))){
                            var source=new BitmapImage();
                            source.BeginInit();source.CacheOption=BitmapCacheOption.OnLoad;
                            source.StreamSource=stream;source.DecodePixelWidth=96;source.EndInit();source.Freeze();
                            if(source.PixelHeight<=256){Cover=source;Tint=Palette(source);}
                        }
                    }catch{Cover=null;}
                }
                Version++;break;
            case "clock":case "line":
                if(p.kind=="line"){Current=p;Visible=true;}
                stamp=Now;
                Playing=p.playing;
                baseTime=p.time+(Playing?Math.Min(2,Math.Max(0,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-p.at)/1000):0);
                break;
        }
        Layout();
        Tick();
    }
    static Color Palette(BitmapSource img){
        var fmt=new FormatConvertedBitmap(img,PixelFormats.Bgra32,null,0);
        var data=new byte[fmt.PixelWidth*fmt.PixelHeight*4];
        fmt.CopyPixels(data,fmt.PixelWidth*4,0);
        double rr=0,gg=0,bb=0,sum=0;
        for(int i=0;i<data.Length;i+=12){
            double b=data[i],g=data[i+1],r=data[i+2];
            double w=(1+Math.Max(r,Math.Max(g,b))-Math.Min(r,Math.Min(g,b)))*data[i+3];
            rr+=r*w;gg+=g*w;bb+=b*w;sum+=w;
        }
        if(sum==0)return Colors.CornflowerBlue;
        return Color.FromRgb((byte)(rr/sum),(byte)(gg/sum),(byte)(bb/sum));
    }
    static void Layout(){
        lastLayout=Now;
        var used=new HashSet<IntPtr>();
        for(int i=0;i<bars.Count;i++){
            var b=bars[i];
            if(O.monitor!="all"&&!(O.monitor=="primary"&&b.Primary)&&!(O.monitor=="second"&&i==1)&&!(O.monitor=="third"&&i==2))continue;
            used.Add(b.Handle);
            Overlay view;Native.RECT rect;
            if(!Visible||!O.enabled||Current==null||!Native.Place(b,O,out rect)){
                if(views.TryGetValue(b.Handle,out view)&&view.IsVisible)view.Hide();
                continue;
            }
            if(!views.TryGetValue(b.Handle,out view)){view=new Overlay();views.Add(b.Handle,view);}
            if(view.Position(rect,b)&&diagnostic)Emit(String.Format("bounds {0} {1} {2} {3} anchor {4} buttons {5}",rect.L,rect.T,rect.R,rect.B,b.Anchor,b.Buttons));
        }
        foreach(var key in new List<IntPtr>(views.Keys))if(!used.Contains(key)){views[key].Close();views.Remove(key);}
    }
    static void Tick(){
        if(Now-lastLayout>.18)Layout();
        bool anim=false;
        foreach(var v in views.Values)if(v.IsVisible)anim|=v.UpdatePicture();
        int ms=anim?(O.fps=="60"?16:33):200;
        if(frames.Interval.TotalMilliseconds!=ms)frames.Interval=TimeSpan.FromMilliseconds(ms);
    }
    static void ScanLoop(){
        while(!done){
            try{
                var found=Native.Scan();
                app.Dispatcher.Invoke(new Action(()=>{bars=found;Layout();Tick();}));
            }catch{}
            Thread.Sleep(1400);
        }
    }
    [STAThread] static void Main(string[] args){
        diagnostic=args.Length==1&&args[0]=="--diagnostic";
        try{Native.SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
        Console.SetIn(new StreamReader(Console.OpenStandardInput(),Encoding.UTF8));Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
        RenderOptions.ProcessRenderMode=System.Windows.Interop.RenderMode.SoftwareOnly;app=new Application{ShutdownMode=ShutdownMode.OnExplicitShutdown};
        app.DispatcherUnhandledException+=(s,e)=>{if(diagnostic)Emit("error "+e.Exception.GetType().Name+" "+e.Exception.Message);e.Handled=true;Exit();};
        app.Startup+=(s,e)=>{
            var scanner=new Thread(ScanLoop){IsBackground=true};scanner.SetApartmentState(ApartmentState.MTA);scanner.Start();
            new Thread(Read){IsBackground=true}.Start();
            frames.Interval=TimeSpan.FromMilliseconds(200);
            frames.Tick+=(sender,ev)=>Tick();frames.Start();
            Emit("ready");
        };
        app.Run();
    }
}
