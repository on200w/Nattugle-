import { execFileSync } from 'node:child_process';
/** Tar bilde av hele skjermen til en PNG-fil. */
export function screenshot(file) {
  if (process.platform === 'darwin') return execFileSync('screencapture', ['-x', file]);
  if (process.platform !== 'win32') return execFileSync('import', ['-window', 'root', file]);
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $s=[System.Windows.Forms.SystemInformation]::VirtualScreen; $b=New-Object System.Drawing.Bitmap $s.Width,$s.Height; [System.Drawing.Graphics]::FromImage($b).CopyFromScreen($s.Left,$s.Top,0,0,$b.Size); $b.Save('${file}')`]);
}
