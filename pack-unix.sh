#!/bin/bash
# bash pack-unix.sh linux|mac-arm64|mac-x64 [full]     Makes the package on Linux or in WSL. Run "node build.mjs" and "node pack.mjs [full]" first.
set -e; W=${ABZAR_WORK:-$HOME/AndroidDev/build/abzar}; T=$(mktemp -d /tmp/abzar-pack-XXXX); if [ "$2" = full ]; then O=$W/dist; RES=$W/res; N=Abzar-Full; else O=$W/dist-small; RES=$W/res-small; N=Abzar; fi; mkdir -p "$O"; V=$(python3 -c "import json;print(json.load(open('$W/out/package.json'))['version'])"); E=45.8.3; trap 'rm -rf "$T"' EXIT; cd "$T"
unz() { python3 - "$1" "$2" <<'P'
import sys,zipfile,os,stat
z=zipfile.ZipFile(sys.argv[1])
for i in z.infolist():
    m=i.external_attr>>16; p=os.path.join(sys.argv[2],i.filename)
    if i.is_dir(): os.makedirs(p,exist_ok=True); continue
    os.makedirs(os.path.dirname(p),exist_ok=True)
    if stat.S_ISLNK(m): os.symlink(z.read(i).decode(),p); continue
    with z.open(i) as a, open(p,'wb') as b:
        while (c:=a.read(1<<20)): b.write(c)
    if m: os.chmod(p,m&0o777)
P
}
# Switches off the ways to misuse the program as a plain Node: RunAsNode, NODE_OPTIONS, --inspect
fuses() { python3 - "$1" <<'P'
import sys
b=bytearray(open(sys.argv[1],'rb').read()); k=b'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'; n=0; i=b.find(k)
while i>=0:
    f=i+len(k)+2
    for j in (0,2,3): b[f+j]=ord('0')
    n+=1; i=b.find(k,f)
assert n; open(sys.argv[1],'wb').write(b); print('fuses',n)
P
}
fill() { rm -rf "$1/default_app.asar"; cp -r "$W/out" "$1/app"; cp -r "$RES/assets" "$1/assets"; if [ $N = Abzar-Full ]; then mkdir -p "$1/bin"; cp "$W/ffmpeg/$2" "$1/bin/ffmpeg"; chmod 755 "$1/bin/ffmpeg"; fi; cp "$W/stage/LICENSE.txt" "$W/stage/THIRD-PARTY.txt" "$W/stage/source.zip" "$1/"; find "$1/app" "$1/assets" -type d -exec chmod 755 {} +; find "$1/app" "$1/assets" "$1"/*.txt "$1/source.zip" -type f -exec chmod 644 {} +; }

if [ "$1" = linux ]; then
  unz "$W/dl/electron/electron-v$E-linux-x64.zip" abzar; mv abzar/electron abzar/abzar; fuses abzar/abzar; fill abzar/resources ffmpeg-linux-x64; cp "$W/stage/icon.png" abzar/abzar.png; (cd abzar/locales; ls | grep -vE '^(en-US|fa|ar|de)\.pak$' | xargs rm -f)
  cat > abzar/abzar.desktop <<D
[Desktop Entry]
Type=Application
Name=Abzar
Comment=PDF, video, audio, speech and file tools that work without the internet
Exec=/opt/abzar/abzar
Icon=abzar
Categories=AudioVideo;Office;Utility;
StartupWMClass=abzar
D
  cat > abzar/install.sh <<'D'
#!/bin/sh
# Puts Abzar into /opt/abzar and adds it to the menu. To remove it: sudo sh install.sh remove
[ "$(id -u)" = 0 ] || exec sudo sh "$0" "$@"
if [ "$1" = remove ]; then rm -rf /opt/abzar /usr/share/applications/abzar.desktop /usr/share/icons/hicolor/512x512/apps/abzar.png /usr/local/bin/abzar; echo "Abzar is removed."; exit; fi
cd "$(dirname "$0")" && mkdir -p /opt/abzar /usr/share/icons/hicolor/512x512/apps /usr/local/bin && cp -r . /opt/abzar/ && chown -R root:root /opt/abzar && chmod 4755 /opt/abzar/chrome-sandbox && cp abzar.png /usr/share/icons/hicolor/512x512/apps/ && cp abzar.desktop /usr/share/applications/ && ln -sf /opt/abzar/abzar /usr/local/bin/abzar && echo "Done. Abzar is in your menu now."
D
  chmod 755 abzar/install.sh; tar --owner=0 --group=0 -cf - abzar | xz -T0 -3 > "$O/$N-$V-linux-x64.tar.xz" &
  mkdir -p d/DEBIAN d/opt d/usr/share/applications d/usr/share/icons/hicolor/512x512/apps d/usr/bin; cp -r abzar d/opt/abzar; rm d/opt/abzar/install.sh; mv d/opt/abzar/abzar.desktop d/usr/share/applications/; mv d/opt/abzar/abzar.png d/usr/share/icons/hicolor/512x512/apps/; ln -s /opt/abzar/abzar d/usr/bin/abzar; chmod 4755 d/opt/abzar/chrome-sandbox; chmod -R go-w d
  cat > d/DEBIAN/control <<D
Package: abzar
Version: $V
Architecture: amd64
Maintainer: Abzar <abzar@localhost>
Installed-Size: $(du -sk d | cut -f1)
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0 | libatspi2.0-0t64, libgbm1, libasound2 | libasound2t64, libdrm2
Section: utils
Priority: optional
Description: PDF, video, audio, speech and file tools that work without the internet
D
  dpkg-deb --root-owner-group -Zxz -z3 --build d "$O/$N-$V-linux-x64.deb"; wait
else
  A=${1#mac-}; unz "$W/dl/electron/electron-v$E-darwin-$A.zip" .; mv Electron.app Abzar.app; mkdir rc; tar xzf "$W"/dl/tools-linux/*.tar.gz -C rc --strip-components=1; R=Abzar.app/Contents
  mv $R/MacOS/Electron $R/MacOS/Abzar; fuses "$R/Frameworks/Electron Framework.framework/Versions/A/Electron Framework"; fill $R/Resources ffmpeg-darwin-$A; cp "$W/stage/icon.icns" $R/Resources/abzar.icns; rm -f $R/Resources/electron.icns
  python3 - $R $V <<'P'
import sys,os,plistlib
R,V=sys.argv[1:]
def ed(p,**k):
    d=plistlib.load(open(p,'rb')); d.update(k); d.pop('ElectronAsarIntegrity',None); plistlib.dump(d,open(p,'wb'))
ed(R+'/Info.plist',CFBundleIdentifier='abzar.tools',CFBundleName='Abzar',CFBundleDisplayName='Abzar',CFBundleExecutable='Abzar',CFBundleIconFile='abzar.icns',CFBundleShortVersionString=V,CFBundleVersion=V,LSApplicationCategoryType='public.app-category.utilities',NSCameraUsageDescription='To record with your camera and to photograph papers.',NSMicrophoneUsageDescription='To record your voice.',NSAudioCaptureUsageDescription='To record the sound of the computer with the screen.')
for s in ('',' (GPU)',' (Plugin)',' (Renderer)'):
    a,b='Electron Helper'+s,'Abzar Helper'+s; F=R+'/Frameworks/'
    os.rename(F+a+'.app',F+b+'.app'); os.rename(F+b+'.app/Contents/MacOS/'+a,F+b+'.app/Contents/MacOS/'+b)
    ed(F+b+'.app/Contents/Info.plist',CFBundleIdentifier='abzar.tools.helper'+s.strip(' ()').lower().join(('.','') if s else ('','')),CFBundleName=b,CFBundleDisplayName=b,CFBundleExecutable=b)
P
  [ ! -f $R/Resources/bin/ffmpeg ] || rc/rcodesign sign $R/Resources/bin/ffmpeg 2>&1 | tail -1; rc/rcodesign sign Abzar.app 2>&1 | tail -2
  python3 - Abzar.app "$O/$N-$V-mac-$A.zip" <<'P'
import sys,os,zipfile,stat
z=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED,compresslevel=6)
for d,ds,fs in os.walk(sys.argv[1]):
    for f in fs+[x for x in ds if os.path.islink(os.path.join(d,x))]:
        p=os.path.join(d,f); l=os.path.islink(p); i=zipfile.ZipInfo(p,(2026,1,1,0,0,0)); i.create_system=3; i.external_attr=(os.lstat(p).st_mode&0xffff)<<16
        if l: z.writestr(i,os.readlink(p)); continue
        i.compress_type=zipfile.ZIP_DEFLATED; z.writestr(i,open(p,'rb').read())
z.close()
P
  rc/rcodesign print-signature-info $R/MacOS/Abzar 2>/dev/null | grep -E "identifier|flags|cdhash" | head -4
fi
ls -la "$O" | grep "$V"
