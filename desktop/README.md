# Windows launcher

Run `npm ci` and `npm run build:desktop` on Windows x64. The executable is written to `dist/desktop/Mistria_Chest_Viewer.exe`. Windows needs the Microsoft Edge WebView2 Runtime to open it.

The executable embeds the Angular production build from `dist/savereader/browser`. Make all changes to the interface, save parser, and inventory behavior in `src/`. Build a new executable to include those changes.

The desktop host opens the latest `game-*.sav` in the Fields of Mistria saves folder. The Angular app receives that file through WebView2 and parses it with the same code as a drag-and-dropped save.

The GitHub Pages workflow builds Angular once. Its Windows job packages those same website files and publishes the executable as the **Mistria-Chest-Viewer-Windows** workflow artifact.
