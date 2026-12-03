param([Parameter(Mandatory)][string] $InstallDir)

$ErrorActionPreference = 'Stop'
$InstallDir = (Resolve-Path -LiteralPath $InstallDir).Path
$executable = Join-Path $InstallDir 'UNFEAL OS.exe'
$icon = Join-Path $InstallDir 'UNFEAL OS.ico'
$bundledIcon = Join-Path $InstallDir 'resources\app\dist\unfeal-icon.ico'
if (!(Test-Path -LiteralPath $executable -PathType Leaf)) { throw "UNFEAL executable missing: $executable" }
Copy-Item -LiteralPath $bundledIcon -Destination $icon

Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

public static class UnfealShortcut
{
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct PropertyKey
    {
        public Guid Format;
        public uint Id;
    }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    private struct PropertyValue
    {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Value;
    }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    private interface IPropertyStore
    {
        void GetCount(out uint count);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropertyValue value);
        void SetValue(ref PropertyKey key, ref PropertyValue value);
        void Commit();
    }

    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(int eventId, uint flags, IntPtr item, IntPtr other);

    public static void SetAppId(string path, string appId)
    {
        var link = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046")));
        var value = new PropertyValue { Type = 31, Value = Marshal.StringToCoTaskMemUni(appId) };
        try
        {
            var file = (IPersistFile)link;
            file.Load(path, 2);
            var properties = (IPropertyStore)link;
            var key = new PropertyKey { Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = 5 };
            properties.SetValue(ref key, ref value);
            properties.Commit();
            file.Save(path, true);
        }
        finally
        {
            Marshal.FreeCoTaskMem(value.Value);
            Marshal.FinalReleaseComObject(link);
        }
    }

    public static void RefreshIcons()
    {
        SHChangeNotify(0x08000000, 0x1000, IntPtr.Zero, IntPtr.Zero);
    }
}
'@

$programs = [Environment]::GetFolderPath('Programs')
$startShortcut = Join-Path $programs 'UNFEAL OS.lnk'
$taskbar = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
$wsh = New-Object -ComObject WScript.Shell
$shell = New-Object -ComObject Shell.Application
$paths = @($startShortcut) + @(Get-ChildItem -LiteralPath $taskbar -Filter '*.lnk' -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)
foreach ($linkPath in $paths) {
    $link = $wsh.CreateShortcut($linkPath)
    if ($linkPath -ne $startShortcut -and $link.TargetPath -ne $executable) { continue }
    $link.TargetPath = $executable
    $link.WorkingDirectory = $InstallDir
    $link.IconLocation = "$icon,0"
    $link.Description = 'UNFEAL OS'
    $link.Save()
    [UnfealShortcut]::SetAppId($linkPath, 'UNFEAL.OS')
    $folder = $shell.NameSpace((Split-Path -LiteralPath $linkPath))
    $appId = $folder.ParseName([IO.Path]::GetFileName($linkPath)).ExtendedProperty('System.AppUserModel.ID')
    if ($appId -ne 'UNFEAL.OS') { throw "Shortcut AppUserModelID verification failed: $linkPath" }
    Write-Output "Verified UNFEAL shortcut: $linkPath"
}
[UnfealShortcut]::RefreshIcons()
