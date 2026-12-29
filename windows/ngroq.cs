// ngroq.exe: starts the ngroq command (ngrol-run.ps1 beside it). Opened without a command it asks for what it needs,
// and it puts itself on the PATH so that `ngroq 3000` works in every new terminal.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

[assembly: AssemblyTitle("ngroq")]
[assembly: AssemblyProduct("ngroq")]
[assembly: AssemblyDescription("A public address for a program on this computer")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

static class Program {
    [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList(uint[] ids, uint count);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, string l, uint flags, uint wait, out IntPtr result);

    static int Main(string[] args) {
        var here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        var own = GetConsoleProcessList(new uint[4], 4) == 1;      // this window was opened only for us
        try { File.Delete(Path.Combine(here, "ngrol.ps1")); } catch (Exception) { }   // from 1.0.1: PowerShell would start it instead of this program
        try { var menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs); if (File.Exists(Path.Combine(menu, "ngroq.lnk"))) File.Delete(Path.Combine(menu, "ngrol.lnk")); } catch (Exception) { }   // its earlier name in the Start menu
        if (args.Length == 0 && own) { try { AddToPath(here); } catch (Exception e) { Console.Error.WriteLine("The ngroq command could not be added to your terminal: " + e.Message); } args = new[] { "--ask" }; Console.Title = "ngroq"; }
        Console.CancelKeyPress += (s, e) => e.Cancel = true;       // Ctrl+C is for the tunnel; we wait until it has ended
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
            "-NoProfile -ExecutionPolicy Bypass -File " + string.Join(" ", new[] { Path.Combine(here, "ngrol-run.ps1") }.Concat(args).Select(Quote))) { UseShellExecute = false };
        int code; using (var p = Process.Start(start)) { p.WaitForExit(); code = p.ExitCode; }
        if (own) { Console.WriteLine(); Console.Write("Press Enter to close."); Console.ReadLine(); }
        return code;
    }

    // Windows' own rules: backslashes double before a quote and at the end.
    static string Quote(string s) { return "\"" + System.Text.RegularExpressions.Regex.Replace(System.Text.RegularExpressions.Regex.Replace(s, @"(\\*)""", @"$1$1\"""), @"(\\+)$", "$1$1") + "\""; }

    static void AddToPath(string here) {
        using (var k = Registry.CurrentUser.CreateSubKey("Environment")) {
            var all = ((string)k.GetValue("Path", "", RegistryValueOptions.DoNotExpandEnvironmentNames)).Split(';').Where(x => x != "").ToList();
            if (all.Count > 0 && string.Equals(all[0].TrimEnd('\\'), here, StringComparison.OrdinalIgnoreCase)) return;
            all.RemoveAll(x => string.Equals(x.TrimEnd('\\'), here, StringComparison.OrdinalIgnoreCase)); all.Insert(0, here);
            k.SetValue("Path", string.Join(";", all), RegistryValueKind.ExpandString);
        }
        IntPtr r; SendMessageTimeout((IntPtr)0xffff, 0x1A, IntPtr.Zero, "Environment", 2, 2000, out r);   // new terminals see it at once
    }
}
