# Runs a command on a Windows desktop of its own that nobody sees, and keeps a list of the window titles there.
#   powershell -File test/unseen.ps1 -Name x -Titles list.txt -Shots folder -Exe program.exe -Line "arguments"
param([string]$Name = 'abzar-test', [string]$Titles, [string]$Shots, [string]$Exe, [string]$Line, [int]$Seconds = 110)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Drawing; using System.Threading; using System.IO;
public static class Unseen {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r, desk, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; } [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  delegate bool W(IntPtr h, IntPtr l);
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string n, IntPtr d, IntPtr m, int f, uint a, IntPtr s);
  [DllImport("user32")] static extern bool SetThreadDesktop(IntPtr d); [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr d, W f, IntPtr l); [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32")] static extern bool PrintWindow(IntPtr h, IntPtr dc, int f);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string a, StringBuilder c, IntPtr p, IntPtr t, bool i, int f, IntPtr e, string d, ref SI s, out PI o); [DllImport("kernel32")] static extern int WaitForSingleObject(IntPtr h, int ms); [DllImport("kernel32")] static extern bool TerminateProcess(IntPtr h, int c); [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int c);
  public static int Run(string name, string exe, string line, string titles, string shots, int seconds) {
    IntPtr d = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero); if (d == IntPtr.Zero) return -1; var s = new SI(); s.cb = Marshal.SizeOf(s); s.desk = name; PI p; if (!CreateProcess(exe, new StringBuilder("\"" + exe + "\" " + line), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref s, out p)) return -2; int code = -3; var seen = new HashSet<string>();
    var t = new Thread(() => { SetThreadDesktop(d); var end = DateTime.Now.AddSeconds(seconds); while (WaitForSingleObject(p.p, 700) != 0) {
      if (DateTime.Now > end) { TerminateProcess(p.p, 9); break; } var l = new List<string>(); EnumDesktopWindows(d, (h, x) => { if (IsWindowVisible(h)) { var b = new StringBuilder(300); GetWindowText(h, b, 300); R r; GetWindowRect(h, out r); int w = r.r - r.l, q = r.b - r.t; if (b.Length > 0 && w > 60 && q > 60) { l.Add(b + "  (" + w + "x" + q + ")"); try { using (var m = new Bitmap(w, q)) { using (var g = Graphics.FromImage(m)) { IntPtr dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); } var n = b.ToString(); foreach (var c in Path.GetInvalidFileNameChars()) n = n.Replace(c, '_'); m.Save(Path.Combine(shots, (n.Length > 60 ? n.Substring(0, 60) : n) + ".png")); } } catch { } } } return true; }, IntPtr.Zero); try { File.WriteAllLines(titles, l); } catch { } } GetExitCodeProcess(p.p, out code); }); t.Start(); t.Join(); return code;
  }
}
'@
New-Item -ItemType Directory -Force $Shots | Out-Null; $env:ABZAR_TITLES = $Titles; exit [Unseen]::Run($Name, $Exe, $Line, $Titles, $Shots, $Seconds)
