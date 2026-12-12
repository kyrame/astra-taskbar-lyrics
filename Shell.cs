using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Collections.Generic;
using System.Windows;
using System.Threading;
using Microsoft.Win32;

internal sealed class Bar {
    public IntPtr Handle;
    public int Anchor, Buttons;
    public double Scale;
    public bool Primary;
    public bool Light;
    public Native.RECT Screen;
}
internal static class Native {
    [StructLayout(LayoutKind.Sequential)] public struct RECT {public int L,T,R,B;}
    [StructLayout(LayoutKind.Sequential)] struct Info {public int size; public RECT full,work; public int flags;}
    public delegate bool Callback(IntPtr h,IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback fn,IntPtr p);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int count);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,int flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor,ref Info data);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr h,IntPtr after,string cls,string title);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] public static extern int GetStyle(IntPtr h,int code);
    [DllImport("user32.dll",EntryPoint="SetWindowLongW")] public static extern int SetStyle(IntPtr h,int code,int style);
    [DllImport("user32.dll")] public static extern uint GetDoubleClickTime();
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    static string Class(IntPtr h){var s=new StringBuilder(180);GetClassName(h,s,s.Capacity);return s.ToString();}
    public static bool Fullscreen(Bar b){
        var h=GetForegroundWindow();
        if(h==IntPtr.Zero||h==b.Handle)return false;
        RECT r; if(!GetWindowRect(h,out r))return false;
        var s=b.Screen;
        if(r.L>s.L||r.T>s.T||r.R<s.R||r.B<s.B)return false;
        var c=Class(h);
        return c!="WorkerW"&&c!="Progman"&&!c.StartsWith("Shell_");
    }
    public static List<Bar> Scan(){
        var bars=new List<Bar>();
        var handles=new List<IntPtr>();
        EnumWindows(delegate(IntPtr h,IntPtr p){
            string c=Class(h);
            if(c=="Shell_TrayWnd"||c=="Shell_SecondaryTrayWnd")handles.Add(h);
            return true;
        },IntPtr.Zero);
        foreach(var h in handles){
            try{
                RECT r,tray;
                var info=new Info{size=Marshal.SizeOf(typeof(Info))};
                if(!GetMonitorInfo(MonitorFromWindow(h,2),ref info)||!GetWindowRect(h,out r)||r.B-r.T>r.R-r.L)continue;
                var b=new Bar{Handle=h,Primary=(info.flags&1)!=0,Screen=info.full,Scale=Math.Max(0.75,GetDpiForWindow(h)/96.0),
                    Anchor=r.R,Buttons=r.L,Light=Convert.ToInt32(Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","SystemUsesLightTheme",0))!=0};
                var notify=FindWindowEx(h,IntPtr.Zero,"TrayNotifyWnd",null);
                if(notify!=IntPtr.Zero&&GetWindowRect(notify,out tray)&&tray.L>r.L&&tray.L<r.R)b.Anchor=tray.L;
                // 只读取任务栏自身的控件矩形和类型。先取托盘最左端，再找应用区最右端。
                try{
                    var cache=new CacheRequest();
                    cache.Add(AutomationElement.ClassNameProperty);
                    cache.Add(AutomationElement.ControlTypeProperty);
                    cache.Add(AutomationElement.BoundingRectangleProperty);
                    cache.AutomationElementMode=AutomationElementMode.None;
                    var root=AutomationElement.FromHandle(h);
                    var bounds=new List<Rect>();
                    using(cache.Activate()){
                        foreach(AutomationElement el in root.FindAll(TreeScope.Descendants,System.Windows.Automation.Condition.TrueCondition)){
                            var p=el.Cached;Rect box=p.BoundingRectangle;
                            if(box.IsEmpty||box.Width<3||box.Height<3||box.Left<r.L||box.Right>r.R+1||box.Bottom<=r.T||box.Top>=r.B)continue;
                            string c=p.ClassName??"";
                            if(c.StartsWith("SystemTray.")||c=="TrayNotifyWnd"||c=="ClockButton"||c=="TrayClockWClass")
                                b.Anchor=Math.Min(b.Anchor,(int)box.Left);
                            else if(p.ControlType==ControlType.Button||p.ControlType==ControlType.ListItem||p.ControlType==ControlType.MenuItem||c.Contains("TaskListButton"))
                                bounds.Add(box);
                        }
                    }
                    foreach(var box in bounds)
                        if(box.Left<b.Anchor&&box.Width<(r.R-r.L)*.7)b.Buttons=Math.Max(b.Buttons,(int)Math.Ceiling(box.Right));
                }catch{}
                if(b.Anchor==r.R)b.Anchor=r.R-(int)((b.Primary?360:120)*b.Scale);
                if(b.Buttons==r.L)b.Buttons=r.L+(int)((r.R-r.L)*.60);
                bars.Add(b);
            }catch{}
        }
        bars.Sort((a,b)=>a.Primary!=b.Primary?(a.Primary?-1:1):a.Screen.L!=b.Screen.L?a.Screen.L.CompareTo(b.Screen.L):a.Screen.T.CompareTo(b.Screen.T));
        return bars;
    }
    public static bool Place(Bar b,Options o,out RECT result){
        result=new RECT();RECT r;
        if(!GetWindowRect(b.Handle,out r)||!IsWindowVisible(b.Handle)||(o.hideFull&&Fullscreen(b)))return false;
        var s=b.Screen;
        int height=r.B-r.T,visible=Math.Min(r.B,s.B)-Math.Max(r.T,s.T);
        if(height<16||visible<height*.85||height>r.R-r.L)return false;
        double d=b.Scale;
        int right=Math.Min(b.Anchor,b.Anchor+(int)Math.Round((o.dx-o.gap)*d));
        int left=o.avoid?b.Buttons+(int)(6*d):r.L;
        int width=Math.Min((int)Math.Round(o.width*d),right-left);
        if(width<48*d||(!o.cover&&width<120*d))return false;
        if(width<120*d)width=(int)(Math.Min(o.size,height/d)*d);
        result=new RECT{L=right-width,R=right,T=r.T,B=r.B};
        return true;
    }
}
