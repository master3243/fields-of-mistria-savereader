using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class Program
{
    private const string Title = "Mistria Save Reader";

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (String.IsNullOrWhiteSpace(local))
                local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string data = Path.Combine(local, "MistriaChestViewer");
            string payload = PreparePayload(data);
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
            {
                string name = new AssemblyName(args.Name).Name;
                if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms")
                    return null;
                return Assembly.LoadFrom(Path.Combine(payload, "runtime", name + ".dll"));
            };
            RunWindow(payload, data);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static string PreparePayload(string data)
    {
        string versions = Path.Combine(data, "versions");
        Directory.CreateDirectory(versions);
        using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("mistria-desktop.zip"))
        using (SHA256 sha = SHA256.Create())
        {
            if (payload == null)
                throw new InvalidOperationException("The website bundle is missing from this executable.");
            string id = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").ToLowerInvariant();
            string installed = Path.Combine(versions, id);
            if (Directory.Exists(installed))
                return installed;

            string staging = Path.Combine(versions, ".extract-" + Guid.NewGuid().ToString("N"));
            try
            {
                payload.Position = 0;
                using (var archive = new ZipArchive(payload, ZipArchiveMode.Read, true))
                    archive.ExtractToDirectory(staging);
                try
                {
                    Directory.Move(staging, installed);
                }
                catch (IOException)
                {
                    if (!Directory.Exists(installed)) throw;
                }
            }
            finally
            {
                if (Directory.Exists(staging))
                    Directory.Delete(staging, true);
            }
            return installed;
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void RunWindow(string payload, string data)
    {
        using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
        using (var window = new ViewerForm(payload, data))
        {
            if (icon != null) window.Icon = icon;
            Application.Run(window);
        }
    }
}
