using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class ViewerForm : Form
{
    private const string HostName = "mistria-desktop.invalid";
    private const string Origin = "https://" + HostName;
    private const string Request = "mistria:read-latest-save";
    private const int MaximumSaveBytes = 32 * 1024 * 1024;
    private static readonly DateTime UnixEpoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    private readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
    private readonly string payload;
    private readonly string profile;
    private bool reading;

    internal ViewerForm(string payload, string data)
    {
        this.payload = payload;
        profile = Path.Combine(data, "browser-profile");
        Text = "Mistria Save Reader";
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1220, 860);
        MinimumSize = new Size(420, 490);
        Controls.Add(browser);
        Shown += async delegate { await InitializeAsync(); };
    }

    private async Task InitializeAsync()
    {
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(payload, "runtime"));
            var options = new CoreWebView2EnvironmentOptions("--disable-background-networking");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
            await browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            CoreWebView2 core = browser.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsWebMessageEnabled = true;
            core.SetVirtualHostNameToFolderMapping(HostName, Path.Combine(payload, "site"),
                CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (sender, args) => { args.Cancel = !IsAppUrl(args.Uri); };
            core.FrameNavigationStarting += (sender, args) => { args.Cancel = !IsAppUrl(args.Uri); };
            core.NewWindowRequested += (sender, args) => { args.Handled = true; };
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (sender, args) =>
            {
                string uri = args.Request.Uri;
                if (!IsAppUrl(uri) && !uri.StartsWith("blob:" + Origin + "/", StringComparison.Ordinal))
                    args.Response = environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
            };
            core.WebMessageReceived += ReadLatestSave;
            core.Navigate(Origin + "/index.html");
        }
        catch (WebView2RuntimeNotFoundException error)
        {
            Console.Error.WriteLine(error);
            MessageBox.Show(this, "Install Microsoft Edge WebView2 Runtime and open the viewer again.",
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            Console.Error.WriteLine(error);
            MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private static bool IsAppUrl(string value)
    {
        Uri uri;
        return Uri.TryCreate(value, UriKind.Absolute, out uri)
            && uri.Scheme == Uri.UriSchemeHttps && uri.Host == HostName && uri.IsDefaultPort;
    }

    private async void ReadLatestSave(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (reading || !IsAppUrl(args.Source) || args.WebMessageAsJson != "\"" + Request + "\"")
            return;
        reading = true;
        object response;
        try
        {
            response = await Task.Run(new Func<object>(ReadSaveWithRetry));
        }
        catch (Exception error)
        {
            response = new { type = "mistria:latest-save", error = error.Message };
        }
        finally
        {
            reading = false;
        }

        if (!IsDisposed && IsAppUrl(browser.CoreWebView2.Source))
        {
            var json = new JavaScriptSerializer { MaxJsonLength = MaximumSaveBytes * 2 };
            browser.CoreWebView2.PostWebMessageAsJson(json.Serialize(response));
        }
    }

    private static object ReadSaveWithRetry()
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                return ReadSave();
            }
            catch (IOException)
            {
                if (attempt == 2) throw;
                System.Threading.Thread.Sleep(175);
            }
        }
    }

    private static object ReadSave()
    {
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FieldsOfMistria", "saves"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "Local", "FieldsOfMistria", "saves")
        };
        var save = folders.Where(Directory.Exists).SelectMany(folder => Directory.EnumerateFiles(folder, "game-*.sav"))
            .Select(path => new FileInfo(path))
            .OrderByDescending(file => file.LastWriteTimeUtc)
            .ThenBy(file => file.FullName, StringComparer.OrdinalIgnoreCase)
            .FirstOrDefault();
        if (save == null)
            throw new InvalidOperationException("No Fields of Mistria save was found. Choose a save file to open it.");

        DateTime modified = save.LastWriteTimeUtc;
        long length = save.Length;
        if (length > MaximumSaveBytes)
            throw new InvalidOperationException("The newest save exceeds 32 MB. Choose it manually to open it.");

        byte[] bytes = new byte[(int)length];
        using (var stream = new FileStream(save.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            int offset = 0;
            while (offset < bytes.Length)
            {
                int count = stream.Read(bytes, offset, bytes.Length - offset);
                if (count == 0)
                    throw new IOException("The game is still writing the save. Open the viewer again when it finishes.");
                offset += count;
            }
        }

        save.Refresh();
        if (save.Length != length || save.LastWriteTimeUtc != modified)
            throw new IOException("The game is still writing the save. Open the viewer again when it finishes.");

        return new
        {
            type = "mistria:latest-save",
            name = save.Name,
            modified = (long)(modified - UnixEpoch).TotalMilliseconds,
            content = Convert.ToBase64String(bytes)
        };
    }
}
