"""Builds dist/ngrol, the Windows app: ngroq.exe, the ngroq command, frp's own client and its licence.  python windows/build.py"""
import hashlib, io, os, shutil, subprocess, sys, urllib.request, zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT / "dist" / "ngrol"; CACHE = ROOT / "dist" / "cache"; V = "0.72.1"
B = f"https://github.com/fatedier/frp/releases/download/v{V}/"; NAME = f"frp_{V}_windows_amd64.zip"
CACHE.mkdir(parents=True, exist_ok=True); shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
zip_ = CACHE / NAME
if not zip_.exists(): zip_.write_bytes(urllib.request.urlopen(B + NAME).read())
sums = urllib.request.urlopen(B + "frp_sha256_checksums.txt").read().decode()
if f"{hashlib.sha256(zip_.read_bytes()).hexdigest()}  {NAME}" not in sums: zip_.unlink(); sys.exit("The download of frp is damaged.")
z = zipfile.ZipFile(zip_)
(OUT / "frpc.exe").write_bytes(z.read(f"frp_{V}_windows_amd64/frpc.exe")); (OUT / "frp-LICENSE.txt").write_bytes(z.read(f"frp_{V}_windows_amd64/LICENSE"))
(OUT / "ca.crt").write_bytes(urllib.request.urlopen("https://frpc.ngrol.de/dl/ca.crt").read()); shutil.copy(ROOT / "client" / "ngrol-run.ps1", OUT)
csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
subprocess.run([str(csc), "/nologo", "/optimize", "/target:exe", "/platform:anycpu", f"/win32icon:{ROOT / 'store' / 'icon.ico'}", f"/out:{OUT / 'ngroq.exe'}", str(ROOT / "windows" / "ngroq.cs")], check=True)
shutil.copy(OUT / "ngroq.exe", OUT / "ngrol.exe")   # My Apps opens this one: an app's path in the store never changes
print(*sorted(f"{f.name} {f.stat().st_size}" for f in OUT.iterdir()), sep="\n")
