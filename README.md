# Abzar

One free app for the jobs that 123apps.com, iLovePDF, Clipchamp, Adobe Acrobat Pro and Microsoft Office are used for. No account, no limits, no uploads: your files stay on your computer.

![The start page with all tools](pictures/home.png)

| Video editor | Documents |
|---|---|
| ![The video editor](pictures/editor.png) | ![A Word file, open in Abzar](pictures/documents.png) |

- **PDF**: merge, split, organise, compress, edit, sign, forms, watermark, page numbers, crop, redact, compare, repair, protect and unlock, PDF/A, OCR, translate, summarise, scan papers, and to and from Word, Excel, PowerPoint, pictures, HTML and Markdown
- **Office**: documents, spreadsheets and presentations that read and write Word, Excel and PowerPoint files (ONLYOFFICE), diagrams that also open Visio files (draw.io), and a whiteboard (Excalidraw)
- **PDF for the office**: review comments with answers and states, Bates numbers, headers and footers, bookmarks, links, attachments, forms that calculate, signing with a certificate and checking signatures, removing hidden information, a check before printing or for screen readers, booklets
- **Pictures**: a picture editor with layers, masks, effects, Photoshop files, cutting out a background and removing an object, a drawing tool for logos and plans, and quick tools for size, format, cropping and more
- **Video**: an editor with a timeline (clips, titles, transitions, filters, music, picture in picture, captions, voice, green screen), plus quick tools to trim, join, crop, turn, resize, compress, change the speed, steady, loop, add text, pictures or subtitles, hide a logo, and record the screen or camera
- **Audio**: trim, join, volume, speed, pitch, equaliser, reverse, noise removal, taking the sound out of a video, recording
- **Speech**: transcribing with Telegram's offline transcriber (40 languages), automatic subtitles, a subtitle editor, translating subtitles, text to speech
- **Converters**: video, audio, pictures, documents, e-books, archives, fonts
- **Workflows**: several tools one after the other with one click
- **Tabs**: several tools open at the same time, each with its own work
- **Big programs**: one click fetches a big free program from its makers, and *Open in* appears next to files it can use. The list below says which one stands for what

## Install

The files are under [Releases](https://github.com/amir-sardarzadeh/Abzar/releases/latest). The app is large because it brings its own browser engine; what it needs beyond that it downloads when you first use it, and asks before.

| Computer | File | How |
|---|---|---|
| Windows 10 or 11 (64 bit) | `Abzar-Setup-1.4.1.exe` | Open it. Windows says the publisher is unknown, because the app is not signed with a paid certificate: *More info*, then *Run anyway*. |
| Ubuntu, Debian, Mint | `Abzar-1.4.1-linux-x64.deb` | `sudo apt install ./Abzar-1.4.1-linux-x64.deb` |
| Other Linux (64 bit) | `Abzar-1.4.1-linux-x64.tar.xz` | Unpack it, then `sh install.sh` in the folder. |
| Mac with Apple chip (M1 or later), macOS 13 or newer | `Abzar-1.4.1-mac-arm64.zip` | Unpack it and drag Abzar to Applications. Open it once, then allow it in *System Settings > Privacy & Security > Open Anyway*. |
| Mac with Intel chip, macOS 13 or newer | `Abzar-1.4.1-mac-x64.zip` | The same. |

If the Mac says the app is damaged, run this once in Terminal: `xattr -dr com.apple.quarantine /Applications/Abzar.app`

`SHA256SUMS.txt` holds the checksums of these files.

## What to use instead of what

| Instead of | Use | Where |
|---|---|---|
| Word, Excel, PowerPoint | Documents, Spreadsheets, Presentations | in Abzar |
| Visio | Diagrams. It opens Visio files and saves its own kind, PDF, SVG or PNG, not Visio files | in Abzar |
| Whiteboard | Whiteboard | in Abzar |
| Clipchamp | Video editor | in Abzar |
| Acrobat Pro | the PDF tools | in Abzar |
| Paint | Picture editor | in Abzar |
| Outlook | Thunderbird | Big programs |
| OneNote | Joplin | Big programs |
| Teams | Element | Big programs, needs a free account |
| Project | GanttProject | Big programs |
| To Do, Planner | Super Productivity | Big programs |
| OneDrive | Syncthing: your own devices keep each other up to date, without a cloud | Big programs |
| Access | LibreOffice Base | Big programs |
| Publisher | Scribus. LibreOffice opens Publisher files | Big programs |
| Edge | Firefox | Big programs |
| Media Player | VLC | Big programs |
| Visual Studio Code | VSCodium | Big programs |
| Notepad | Notepad++ | Big programs, only for Windows |
| Photoshop, Illustrator, InDesign, Lightroom, Premiere, After Effects, Audition, Animate, Bridge | GIMP or Krita, Inkscape, Scribus, darktable, Kdenlive, Friction, Audacity, OpenToonz, digiKam | Big programs |

There is no free program that does all of what Power BI does. Spreadsheets makes charts and pivot tables.

## Parts that are downloaded when you need them

PDF, picture and archive tools work straight away. For the big things the app asks first, shows the size, the maker and the licence, and downloads them once from the maker's own address. Each file is checked against a fixed checksum before it is used. After that it works without the internet.

| Part | Size | From |
|---|---|---|
| Video and audio engine (FFmpeg) | 19 to 30 MB | GitHub |
| Document and e-book converter (Pandoc) | 17 MB | npm |
| Editors for documents, spreadsheets and presentations (ONLYOFFICE) | 71 MB | GitHub |
| Transcriber, for each language (Telegram) | 30 to 39 MB | Hugging Face |
| Translation, for each direction (Mozilla; English with Persian and Arabic) | 22 to 37 MB | Mozilla |
| Voices (Piper): English, Persian, Arabic, Kurdish | 21 to 24 MB | GitHub |
| Picture editor: remove the background (IS-Net) | 44 MB | Hugging Face |
| Picture editor: remove an object (MI-GAN) | 30 MB | Hugging Face |

**Settings, Parts and languages** lists them all, downloads everything at once, removes what you no longer want, and takes files you downloaded elsewhere if a site is blocked where you are.

The Persian, Arabic and Kurdish voices are for **non-commercial use only**. The English voice is in the public domain.

## Getting around

- Drop files anywhere, or paste them. The start page then shows what can be done with exactly these files, the most likely tools first.
- Ctrl and a click, the wheel button or the right button opens a tool in a new tab. Work in the other tabs goes on, and a tab with unsaved work asks before it closes.
- Every result offers the next step with the same file, and a way back to the options.
- The search understands other words ("make smaller", "join") and small typing mistakes.

| Keys | What they do |
|---|---|
| Ctrl+K | Find a tool from anywhere |
| Ctrl+O | Choose files |
| Ctrl+V | Use a copied file or picture |
| Ctrl+T, Ctrl+W | Open and close a tab |
| Ctrl+Tab, Ctrl+Shift+Tab | Go to the next or the previous tab |
| Ctrl+Shift+T | Bring the last closed tab back |
| Ctrl+S | Save, in the editors |
| Ctrl+Enter | Start |
| Arrow keys | Move between the tools on the start page |
| Alt+Left | Back to the start page |
| Ctrl and the wheel, Ctrl+0 | Zoom, and fit the width, in the PDF editors |

On a Mac, use Command in place of Ctrl.

## Good to know

- Version 1.4.1 was tried like this: every tool with every choice and nearly every kind of file on Windows 11; the main tools and all editors on fresh installations of Windows Server 2022 and 2025, Ubuntu 22.04 and 24.04, and on macOS 15 with an Apple and an Intel chip. Not tried: Windows 10, other versions of Linux and macOS, Microsoft Project (`.mpp`) files, and a real camera or microphone.
- The app goes online in three cases only, always when you ask for it: downloading a part, downloading a big program, and turning a web address into a PDF. The picture editor, the drawing tool and the editors for documents and diagrams are programs of others; they run closed off, without the internet and without access to your files except the ones you open.
- Results are saved next to the original file, never over it. Settings can name one folder for everything.
- Word, Excel and PowerPoint files are converted with Microsoft Office when it is installed on Windows, or with LibreOffice when that is installed. Otherwise the app's own converter does it, also for old `.doc`, `.xls` and `.ppt` files and for OpenDocument files.
- The office editors use the fonts of your computer. Where Arial, Calibri, Cambria, Times New Roman or Courier New are missing, free fonts with the same widths stand in, so lines and pages stay as they were.
- Printing from the office editors makes a PDF and opens it; print from there. Macros in Office files are kept out, and two people cannot work in one file at the same time.
- Pictures in old Visio files that are kept in the WMF or EMF format may be missing.
- What was not saved in an office editor is kept as a draft and offered the next time, also after a power cut.
- Asking other people for a signature by e-mail needs a server, so it is not included. The same goes for Clipchamp's library of stock videos and music.
- Compared with Acrobat Pro, rewriting whole paragraphs is weaker, and tags for screen readers are checked but not made.
- A signature with your own certificate shows that a file was not changed. Other programs call it "unknown" until the other person trusts your certificate; a certificate from an official provider (.p12 or .pfx) works too.
- The big programs are not part of Abzar. Those that need no installation can be removed on the same page; the others bring their own setup. OpenToonz, LibreOffice and VLC have no package for Linux that Abzar could fetch (your software centre has the last two), and darktable, Scribus and Blender have none for Macs with an Intel chip.
- Removing the app leaves the downloaded parts behind. Remove them in Settings first, or delete the folder `Abzar` in `%APPDATA%` (Windows), `~/.config` (Linux) or `~/Library/Application Support` (Mac).

## For developers

```
src/engine    all tools, plain JavaScript and WebAssembly, no knowledge of the computer it runs on
src/desktop   the desktop shell (Electron): window, jobs, files; platform.js is what a phone version would replace
src/ui        the pages, without a framework
src/embed     the frames in which miniPaint, SVG-Edit, ONLYOFFICE, draw.io and Excalidraw run
test          tests that run inside the real app
```

The big things (libraries, models, results) live outside the source, in `~/AndroidDev/build/abzar` or the folder named in `ABZAR_WORK`. You need Node 22 or newer; the Linux and Mac packages are made on Linux or in WSL.

```
node fetch.mjs all                gets and checks everything the build needs; "full" adds the big parts
node build.mjs assets             lays out the engines and builds the program; later "node build.mjs" is enough
node pack.mjs                     Windows installer; "node pack.mjs full" makes the edition with all parts inside
bash pack-unix.sh linux           Linux packages; mac-arm64 and mac-x64 for the Mac; also with "full"
bash test/run.sh media.mjs 4      a test file in 4 parallel parts; also pdf, pro, office, speech, editor, flows, ui, tabs, apps, hard, parts, small, programs
node test/packaged.mjs <Abzar.exe> <samples> <results>    drives a finished package from outside
node test/every.mjs <Abzar.exe> <results>                 runs every tool with every choice and every kind of file
bash test/bigrun.sh a krita       really starts a big program with a file, on a Windows desktop nobody sees
```

## About other products

The names of other programs and companies belong to their owners. They are named here only to say what Abzar can stand in for. Abzar has no connection with them.

## Licence

GNU Affero General Public License 3 or later, because the app contains MuPDF (AGPL). You may use, share and change it. Whoever passes it on must offer this source code too: it is inside the app, and Settings, About saves a copy. The licences of all parts are in `THIRD-PARTY.txt` inside the app.
