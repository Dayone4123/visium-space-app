param([Parameter(Mandatory=$true)][ValidateSet('Vizium','Violetta')][string]$Brand)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Add-Type -AssemblyName System.Drawing
if($Brand -eq 'Violetta') {
    # Reuse the existing approved matte-removal implementation, without running
    # its Build method or changing the full logos. Crop exactly the same region
    # as the previous favicon, now at original source resolution.
    $previous=Get-Content (Join-Path $PSScriptRoot 'prepare-transparent-brand.ps1') -Raw -Encoding UTF8
    Invoke-Expression $previous.Substring(0,$previous.LastIndexOf('[OwnerBrandRaster]::Build'))
    $original=[OwnerBrandRaster]::Prepare((Join-Path $root 'public/brand/originals/violetta-owner.jpg'),$false)
    try { $mark=$original.Clone([Drawing.Rectangle]::new(110,110,350,430),[Drawing.Imaging.PixelFormat]::Format32bppArgb) }
    finally { $original.Dispose() }
    $source=Join-Path $root 'public/brand/violetta-mark.png'
    $mark.Save($source,[Drawing.Imaging.ImageFormat]::Png); $mark.Dispose()
} else { $source=Join-Path $root 'public/brand-mark.svg' }
Add-Type -ReferencedAssemblies System.Drawing,System.Xml,System.Core -TypeDefinition @'
using System;
using System.IO;
using System.Linq;
using System.Xml;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
public static class SiteIconSet {
 static Bitmap Source(string path) {
  if(!path.EndsWith(".svg")) return new Bitmap(path);
  // Rasterize the actual existing straight-line SVG paths. No tracing,
  // replacement geometry, rotation or mirroring is involved.
  XmlDocument xml=new XmlDocument(); xml.Load(path);
  Bitmap bitmap=new Bitmap(1000,1000,PixelFormat.Format32bppArgb);
  using(Graphics g=Graphics.FromImage(bitmap)) {
   g.SmoothingMode=SmoothingMode.AntiAlias; g.ScaleTransform(10,10);
   foreach(XmlNode node in xml.GetElementsByTagName("path")) {
    string d=node.Attributes["d"].Value;
    if(!Regex.IsMatch(d,@"^\s*M[\d\s.,MLZ-]+$")) throw new Exception("Unsupported SVG path; use a real renderer");
    var nums=Regex.Matches(d,@"-?\d+(?:\.\d+)?").Cast<Match>().Select(m=>float.Parse(m.Value,CultureInfo.InvariantCulture)).ToArray();
    PointF[] points=new PointF[nums.Length/2];
    for(int i=0;i<points.Length;i++) points[i]=new PointF(nums[2*i],nums[2*i+1]);
    using(Brush fill=new SolidBrush(ColorTranslator.FromHtml(node.Attributes["fill"].Value))) g.FillPolygon(fill,points);
   }
  }
  return bitmap;
 }
 static Rectangle Bounds(Bitmap source) {
  int l=source.Width,t=source.Height,r=-1,b=-1;
  for(int y=0;y<source.Height;y++) for(int x=0;x<source.Width;x++) if(source.GetPixel(x,y).A>12) {l=Math.Min(l,x);r=Math.Max(r,x);t=Math.Min(t,y);b=Math.Max(b,y);}
  if(r<l) throw new Exception("Empty mark"); return Rectangle.FromLTRB(l,t,r+1,b+1);
 }
 static byte[] Render(Bitmap source,Rectangle bounds,int size,double fraction,bool opaque) {
  using(Bitmap result=new Bitmap(size,size,PixelFormat.Format32bppArgb)) {
   using(Graphics g=Graphics.FromImage(result)) using(ImageAttributes attrs=new ImageAttributes()) {
    g.Clear(opaque ? Color.White : Color.Transparent);
    g.InterpolationMode=InterpolationMode.HighQualityBicubic; g.PixelOffsetMode=PixelOffsetMode.HighQuality; g.CompositingQuality=CompositingQuality.HighQuality;
    attrs.SetWrapMode(WrapMode.TileFlipXY);
    double scale=size*fraction/Math.Max(bounds.Width,bounds.Height);
    int w=(int)Math.Round(bounds.Width*scale),h=(int)Math.Round(bounds.Height*scale);
    g.DrawImage(source,new Rectangle((size-w)/2,(size-h)/2,w,h),bounds.X,bounds.Y,bounds.Width,bounds.Height,GraphicsUnit.Pixel,attrs);
   }
   using(MemoryStream ms=new MemoryStream()){result.Save(ms,ImageFormat.Png);return ms.ToArray();}
  }
 }
 public static void Build(string sourcePath,string output) {
  using(Bitmap source=Source(sourcePath)) {
   Rectangle bounds=Bounds(source);
   foreach(int n in new int[]{16,32,48,96}) File.WriteAllBytes(Path.Combine(output,"favicon-"+n+"x"+n+".png"),Render(source,bounds,n,.90,false));
   File.WriteAllBytes(Path.Combine(output,"favicon.png"),Render(source,bounds,96,.90,false));
   File.WriteAllBytes(Path.Combine(output,"apple-touch-icon.png"),Render(source,bounds,180,.76,true));
   foreach(int n in new int[]{192,512}) {
    File.WriteAllBytes(Path.Combine(output,"icon-"+n+"x"+n+".png"),Render(source,bounds,n,.76,true));
    // A 56% square fits in the central 80% safe circle of a maskable icon.
    File.WriteAllBytes(Path.Combine(output,"icon-maskable-"+n+"x"+n+".png"),Render(source,bounds,n,.56,true));
   }
   byte[][] pngs=new int[]{16,32,48}.Select(n=>Render(source,bounds,n,.90,false)).ToArray();
   using(BinaryWriter ico=new BinaryWriter(File.Create(Path.Combine(output,"favicon.ico")))) {
    ico.Write((ushort)0);ico.Write((ushort)1);ico.Write((ushort)3);
    uint offset=6+16*3;
    for(int i=0;i<3;i++) {int n=new int[]{16,32,48}[i];ico.Write((byte)n);ico.Write((byte)n);ico.Write((byte)0);ico.Write((byte)0);ico.Write((ushort)1);ico.Write((ushort)32);ico.Write((uint)pngs[i].Length);ico.Write(offset);offset+=(uint)pngs[i].Length;}
    foreach(byte[] png in pngs) ico.Write(png);
   }
  }
 }
}
'@
[SiteIconSet]::Build($source,(Join-Path $root 'public'))
if($Brand -eq 'Violetta') {
    Copy-Item -LiteralPath (Join-Path $root 'public/favicon.png') -Destination (Join-Path $root 'public/brand/favicon-transparent.png')
}
Write-Output "Generated $Brand icons from $source"
