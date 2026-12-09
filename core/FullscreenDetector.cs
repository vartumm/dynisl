using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace DynislCore
{
    public class FullscreenDetector
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern IntPtr GetShellWindow();

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [DllImport("user32.dll")]
        private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        private const int GWL_STYLE = -16;
        private const int WS_CAPTION = 0x00C00000;
        private const uint MONITOR_DEFAULTTONEAREST = 2;
        private const int DWMWA_CLOAKED = 14;

        public static bool IsForegroundFullscreen()
        {
            try
            {
                IntPtr fg = GetForegroundWindow();
                if (fg == IntPtr.Zero) return false;
                if (fg == GetShellWindow()) return false;
                if (IsIconic(fg)) return false;

                // Maximized desktop windows (e.g. Chrome/Edge/Discord/Telegram even with auto-hide taskbar)
                // should never be treated as exclusive/borderless fullscreen games.
                if (IsZoomed(fg)) return false;

                if (DwmGetWindowAttribute(fg, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
                    return false;

                // Check process name - never hide for own app or Windows shell
                GetWindowThreadProcessId(fg, out uint pid);
                if (pid > 0)
                {
                    try
                    {
                        using var proc = Process.GetProcessById((int)pid);
                        string pName = proc.ProcessName.ToLowerInvariant();
                        if (pName.Contains("electron") || pName.Contains("dynisl") ||
                            pName == "explorer" || pName == "searchhost" ||
                            pName == "startmenuexperiencehost" || pName == "shellexperiencehost")
                            return false;
                    }
                    catch { }
                }

                StringBuilder className = new StringBuilder(256);
                GetClassName(fg, className, 256);
                string cls = className.ToString();
                if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" ||
                    cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" ||
                    cls == "Windows.UI.Core.CoreWindow")
                    return false;

                int style = GetWindowLong(fg, GWL_STYLE);

                // If window has standard caption/titlebar (WS_CAPTION), it's a regular desktop app, NOT a fullscreen game!
                if ((style & WS_CAPTION) == WS_CAPTION)
                {
                    return false;
                }

                if (!GetWindowRect(fg, out RECT rect))
                    return false;

                // Compare against the physical bounds of the monitor hosting the foreground window
                IntPtr hMon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
                if (hMon == IntPtr.Zero) return false;

                MONITORINFO mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
                if (!GetMonitorInfo(hMon, ref mi)) return false;

                return rect.Left <= mi.rcMonitor.Left &&
                       rect.Top <= mi.rcMonitor.Top &&
                       rect.Right >= mi.rcMonitor.Right &&
                       rect.Bottom >= mi.rcMonitor.Bottom;
            }
            catch { }

            return false;
        }
    }
}
