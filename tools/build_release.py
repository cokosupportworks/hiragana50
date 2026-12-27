"""Run after editing app assets; publish the generated files in the same deployment."""
from pathlib import Path
import hashlib,json,re
root=Path(__file__).resolve().parent.parent
version='2.3.7'
paths=sorted(p for p in root.rglob('*') if p.is_file() and not any(x.startswith('.') or x=='tools' for x in p.relative_to(root).parts) and p.name not in {'sw.js','version.json','audio_packer.html','README.md'} and p.suffix in {'.html','.js','.css','.json','.png','.wav','.mp3','.gz','.webmanifest'})
client=root/'offline.js'
text=client.read_text()
normalized=re.sub(r"const BUILD = '[^']*';", "const BUILD = '__BUILD__';", text)
client.write_text(normalized)
hash=hashlib.sha256()
for p in paths:
    hash.update(p.relative_to(root).as_posix().encode())
    hash.update(p.read_bytes())
build=version+'-'+hash.hexdigest()[:16]
client.write_text(normalized.replace('__BUILD__',build))
files=[{'path':p.relative_to(root).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in paths]
release={'version':version,'build':build,'files':files}
(root/'sw.js').write_text((root/'tools/sw-template.js').read_text().replace('__RELEASE__',json.dumps(release,ensure_ascii=False)))
(root/'version.json').write_text(json.dumps({'version':version,'build':build},indent=2)+'\n')
print(f'{build}: {len(files)} files, {sum(p.stat().st_size for p in paths):,} bytes')
