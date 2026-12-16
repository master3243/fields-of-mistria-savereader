# Mistria Save Reader

A browser and Windows save viewer for Fields of Mistria. It shows chest contents, museum donations, duplicate items across chests, and progress toward level 60 for all nine skills.

Load a `.sav` usually located in: `%LOCALAPPDATA%\FieldsOfMistria\saves`.

Skill levels and remaining XP use the [published level thresholds](https://justgameguides.com/game/fields-of-mistria/skills) from game build 25583279.

# Try it online: https://master3243.github.io/fields-of-mistria-savereader/

## Create .exe

To make a `.exe` from a fresh clone on Windows x64, install a Node.js version supported by `package.json` (20.19+, 22.12+, or 24+) and run these commands in PowerShell from the repository root:

```powershell
npm ci
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-desktop.ps1
```

The executable is created at `dist\desktop\Mistria_Chest_Viewer.exe`. The script builds the website and embeds that same Angular build in the executable. Opening it automatically loads the latest local Fields of Mistria save.

The first build needs internet access to download the WebView2 SDK. Running the executable requires the Microsoft Edge WebView2 Runtime.
