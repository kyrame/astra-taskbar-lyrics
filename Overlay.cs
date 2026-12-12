using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Input;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Threading;
using System.Globalization;

internal sealed class Overlay : Window {
    readonly Picture layer=new Picture();
    IntPtr handle;
    Native.RECT last;
    double scale=1;
    bool light;
    int version=-1;
    string id="";
    readonly DispatcherTimer click=new DispatcherTimer();
    string pending;
    public Overlay(){
        Title="Astra 任务栏歌词";
        WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;
        AllowsTransparency=true;Background=Brushes.Transparent;
        ShowInTaskbar=false;ShowActivated=false;Topmost=true;Focusable=false;
        WindowStartupLocation=WindowStartupLocation.Manual;
        Width=1;Height=1;Left=-30000;Top=-30000;
        Content=layer;layer.ClipToBounds=true;
        var helper=new WindowInteropHelper(this);
        handle=helper.EnsureHandle();
        HwndSource.FromHwnd(handle).AddHook(Hook);
        click.Interval=TimeSpan.FromMilliseconds(Native.GetDoubleClickTime()+12);
        click.Tick+=(s,e)=>{click.Stop();if(IsVisible)Host.Action(pending);};
        Closed+=(s,e)=>click.Stop();
        MouseLeftButtonDown+=(s,e)=>{
            if(e.ClickCount==2){click.Stop();Host.Action("show");}
            else{
                pending=Host.O.cover&&e.GetPosition(this).X<Host.O.size+5?"toggle":Host.O.click;
                click.Stop();if(pending!="none")click.Start();
            }
            e.Handled=true;
        };
        MouseWheel+=(s,e)=>{Host.Action(e.Delta>0?"up":"down");e.Handled=true;};
        var menu=new ContextMenu();
        string[] captions={"打开 Folia","播放 / 暂停","上一首","下一首","临时隐藏歌词"};
        string[] ops={"show","toggle","previous","next","hide"};
        for(int i=0;i<ops.Length;i++){
            var action=ops[i];var item=new MenuItem{Header=captions[i]};
            item.Click+=(s,e)=>Host.Action(action);
            menu.Items.Add(item);
        }
        ContextMenu=menu;
        ToolTipService.SetInitialShowDelay(this,450);
    }
    IntPtr Hook(IntPtr h,int msg,IntPtr w,IntPtr l,ref bool handled){
        if(msg==0x21){handled=true;return new IntPtr(3);}
        if(msg==0x84&&Host.O.mouse=="art"){
            int x=(short)(l.ToInt64()&0xffff);
            if(!Host.O.cover||x-last.L>(Host.O.size+4)*scale){handled=true;return new IntPtr(-1);}
        }
        return IntPtr.Zero;
    }
    public bool Position(Native.RECT r,Bar b){
        bool changed=!IsVisible||!last.Equals(r)||b.Scale!=scale||b.Light!=light||version!=Host.Version;
        if(changed){
            last=r;scale=b.Scale;light=b.Light;version=Host.Version;
            int style=Native.GetStyle(handle,-20)|0x08000080;
            if(Host.O.mouse=="pass"||(Host.O.mouse=="art"&&!Host.O.cover))style|=32;else style&=~32;
            Native.SetStyle(handle,-20,style);
            if(!IsVisible)Show();
            layer.Reset(light);
        }
        Native.RECT actual;
        if(changed||!Native.GetWindowRect(handle,out actual)||!actual.Equals(r)){
            Native.SetWindowPos(handle,new IntPtr(-1),r.L,r.T,r.R-r.L,r.B-r.T,0x10|0x40);
        }else Native.SetWindowPos(handle,new IntPtr(-1),0,0,0,0,0x13);
        return changed;
    }
    public bool UpdatePicture(){
        var p=Host.Current;
        if(id!=p.id){
            id=p.id;
            ToolTip=p.title+(String.IsNullOrEmpty(p.artist)?"":"\n"+p.artist)+(String.IsNullOrEmpty(p.album)?"":" · "+p.album)+
                (p.line==null?"":"\n"+p.line.text);
        }
        return layer.Refresh();
    }
}
internal sealed class Picture : FrameworkElement {
    sealed class Row {
        public FormattedText Main,Sub,Highlight;
        public double[] Edge;
        public Packet Packet;
        public bool Timed;
    }
    Row current,previous;
    bool light,dirty=true;
    double started;
    static readonly CultureInfo culture=CultureInfo.GetCultureInfo("zh-CN");
    public Picture(){SizeChanged+=(s,e)=>Reset(light);}
    public void Reset(bool isLight){light=isLight;dirty=true;InvalidateVisual();}
    static double Limit(double x,double a,double b){return Math.Max(a,Math.Min(x,b));}
    static Color Blend(Color a,Color b,double f){
        return Color.FromRgb((byte)(a.R+(b.R-a.R)*f),(byte)(a.G+(b.G-a.G)*f),(byte)(a.B+(b.B-a.B)*f));
    }
    static Color Parse(string value,Color fallback){
        try{return (Color)ColorConverter.ConvertFromString(value);}catch{return fallback;}
    }
    static Brush BrushOf(Color color,double opacity){
        var b=new SolidColorBrush(color){Opacity=opacity};b.Freeze();return b;
    }
    FormattedText Format(string content,Typeface font,double size,Brush brush){
        return new FormattedText(content??"",culture,FlowDirection.LeftToRight,font,size,brush,VisualTreeHelper.GetDpi(this).PixelsPerDip);
    }
    static double Edge(FormattedText ft,int pos,int length){
        if(pos<=0)return 0;if(pos>=length)return ft.WidthIncludingTrailingWhitespace;
        var g=ft.BuildHighlightGeometry(new Point(),0,pos);
        return g==null||g.Bounds.IsEmpty?0:g.Bounds.Right;
    }
    Row Build(Packet p){
        var o=Host.O;
        var normal=light?Color.FromRgb(25,31,40):Color.FromRgb(248,250,255);
        if(o.theme=="light")normal=Colors.White;
        if(o.theme=="dark")normal=Color.FromRgb(20,23,28);
        if(o.theme=="custom")normal=Parse(o.ink,normal);
        var color=normal;
        if(o.accentMode=="custom")color=Parse(o.accent,normal);
        if(o.accentMode=="album"){
            color=Host.Cover!=null?Host.Tint:Color.FromRgb(37,148,225);
            double lum=(.30*color.R+.59*color.G+.11*color.B)/255;
            bool darkInk=(normal.R+normal.G+normal.B)<380;
            if(darkInk&&lum>.38)color=Blend(color,Colors.Black,1-.38/lum);
            if(!darkInk&&lum<.74)color=Blend(color,Colors.White,(.74-lum)/(1-lum));
        }
        var l=p.line;
        string title=l==null?p.title:l.text;
        string sub=l==null?String.Join(" · ",Array.FindAll(new[]{p.artist,p.album},s=>!String.IsNullOrWhiteSpace(s))):
            o.subtitle=="translation"?l.tr:o.subtitle=="romanization"?l.rom:"";
        bool two=!String.IsNullOrWhiteSpace(sub)&&ActualHeight>=32;
        var family=new FontFamily(String.IsNullOrWhiteSpace(o.font)?"Microsoft YaHei UI":o.font);
        var font=new Typeface(family,FontStyles.Normal,FontWeights.Medium,FontStretches.Normal);
        double size=two?Math.Min(o.fontSize-1,ActualHeight*.32):Math.Min(o.fontSize,ActualHeight*.7);
        var row=new Row{Packet=p,Timed=l!=null&&o.mode=="karaoke"&&l.parts!=null&&l.parts.Length>0};
        row.Main=Format(title,font,size,BrushOf(normal,row.Timed?.62:1));
        if(two)row.Sub=Format(sub,new Typeface(family,FontStyles.Normal,FontWeights.Normal,FontStretches.Normal),Math.Min(ActualHeight*.26,Limit(size*.80,10,14)),BrushOf(normal,.78));
        if(row.Timed){
            row.Highlight=Format(title,font,size,BrushOf(color,1));
            row.Edge=new double[l.parts.Length*2];
            for(int i=0;i<l.parts.Length;i++){
                row.Edge[i*2]=Edge(row.Main,l.parts[i].from,title.Length);
                row.Edge[i*2+1]=Edge(row.Main,l.parts[i].to,title.Length);
            }
        }
        return row;
    }
    public bool Refresh(){
        var p=Host.Current;
        if(p==null||ActualHeight<1||ActualWidth<1)return false;
        bool changed=current==null||current.Packet.id!=p.id;
        if(dirty||changed){
            previous=changed&&!dirty&&current!=null&&current.Packet.title==p.title?current:null;
            current=Build(p);started=Host.Now;dirty=false;
            InvalidateVisual();
        }
        if(Host.Now-started>.19)previous=null;
        bool moving=previous!=null||(Host.Playing&&p.line!=null&&Host.Time<p.line.end+.2&&
          (current.Timed||(Host.O.scroll&&(current.Main.Width>Room||current.Sub!=null&&current.Sub.Width>Room))));
        if(moving||wasMoving||lastTime!=Host.Time&&!Host.Playing)InvalidateVisual();
        wasMoving=moving;lastTime=Host.Time;
        return moving;
    }
    bool wasMoving;
    double lastTime;
    double CoverSize{get{return Math.Max(0,Math.Min(Host.O.size,ActualHeight-4));}}
    double Room{get{return ActualWidth-(Host.O.cover?CoverSize+10:0);}}
    static double Sung(Row row,double t){
        var words=row.Packet.line.parts;
        double result=0;
        for(int i=0;i<words.Length;i++){
            var w=words[i];if(t<w.a)break;
            result=row.Edge[i*2]+(row.Edge[i*2+1]-row.Edge[i*2])*Limit((t-w.a)/(w.b-w.a),0,1);
            if(t<w.b)break;
        }
        return result;
    }
    void DrawRow(DrawingContext dc,Row r,double top,double opacity){
        double w=Room,x=ActualWidth-w,t=Host.Time;
        var l=r.Packet.line;
        double fraction=l==null?0:Limit((t-l.start)/Math.Max(.1,l.end-l.start),0,1);
        double lineWidth=r.Main.Width;
        double edge=r.Timed?Sung(r,t):lineWidth*fraction;
        double shift=Host.O.scroll?Limit(edge-w*.53,0,Math.Max(0,lineWidth-w+2)):0;
        double h=r.Main.Height+(r.Sub!=null?r.Sub.Height+1:0);
        double y=Math.Round((ActualHeight-h)/2)+Host.O.dy+top;
        dc.PushOpacity(opacity);
        dc.PushClip(new RectangleGeometry(new Rect(x,0,w,ActualHeight)));
        dc.DrawText(r.Main,new Point(x-shift,y));
        if(r.Timed&&edge>0){
            dc.PushClip(new RectangleGeometry(new Rect(x-shift,0,edge,ActualHeight)));
            dc.DrawText(r.Highlight,new Point(x-shift,y));dc.Pop();
        }
        if(r.Sub!=null){
            double dx=Host.O.scroll?Math.Max(0,r.Sub.Width-w+2)*fraction:0;
            dc.DrawText(r.Sub,new Point(x-dx,y+r.Main.Height+1));
        }
        dc.Pop();dc.Pop();
    }
    protected override void OnRender(DrawingContext dc){
        if(current==null||ActualHeight<1||ActualWidth<1)return;
        var opt=Host.O;
        if(opt.mouse=="all")dc.DrawRectangle(BrushOf(Colors.Black,.005),null,new Rect(RenderSize));
        if(opt.cover){
            double size=Math.Min(CoverSize,ActualWidth);
            var rect=new Rect(0,Math.Round((ActualHeight-size)/2)+opt.dy,size,size);
            dc.PushClip(new RectangleGeometry(rect,5,5));
            if(Host.Cover!=null)dc.DrawImage(Host.Cover,rect);
            else{
                dc.DrawRectangle(new LinearGradientBrush(Color.FromRgb(94,140,192),Color.FromRgb(46,61,95),55),null,rect);
                var note=Format("♫",new Typeface("Segoe UI Symbol"),size*.58,Brushes.White);
                dc.DrawText(note,new Point((size-note.Width)/2,rect.Y+(size-note.Height)/2));
            }
            dc.Pop();
        }
        if(Room<25)return;
        if(previous==null||opt.mode=="plain"){DrawRow(dc,current,0,1);return;}
        double k=Limit((Host.Now-started)/.18,0,1);k=k*k*(3-2*k);
        double gap=opt.mode=="slide"?ActualHeight*.8:0;
        DrawRow(dc,previous,-gap*k,1-k);DrawRow(dc,current,gap*(1-k),k);
    }
}
