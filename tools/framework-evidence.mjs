import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const workspace = join(root, 'apps/basenative-framework/workspace');
const out = join(root, 'libs/basenative/src/framework-release.generated.json');
const parse = file => JSON.parse(readFileSync(file, 'utf8'));
const text = file => readFileSync(file, 'utf8').replaceAll('\r\n','\n');

// Only local, committed workspace facts. No registry query, release claim,
// execution, provider configuration, or operational data is included.
export function frameworkReleaseEvidence() {
  const changes=join(workspace,'.changeset');
  const config=parse(join(changes,'config.json'));
  const fixed = config.fixed.map(group=>[...group].sort());
  const packages = readdirSync(join(workspace,'packages'),{withFileTypes:true})
    .filter(dir=>dir.isDirectory()&&existsSync(join(workspace,'packages',dir.name,'package.json')))
    .map(dir=>{
      const folder=join(workspace,'packages',dir.name), pkg=parse(join(folder,'package.json'));
      if(!/^@basenative\/[a-z0-9-]+$/.test(pkg.name)||typeof pkg.version!=='string')throw new Error('Invalid framework package '+dir.name);
      return {name:pkg.name,version:pkg.version,private:pkg.private===true,
        fixedGroup:fixed.findIndex(group=>group.includes(pkg.name))+1,
        changelog:existsSync(join(folder,'CHANGELOG.md'))};
    }).sort((a,b)=>a.name.localeCompare(b.name,'en'));
  const pending = readdirSync(changes,{withFileTypes:true}).filter(entry=>entry.isFile()&&entry.name.endsWith('.md')&&entry.name!=='README.md')
    .map(file=>file.name).sort();
  const roadmap = [...text(join(workspace,'docs/roadmap.md'))
    .matchAll(/^## ([^\n]+)\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)].map(([,heading,section])=>{
      const rows=[...section.matchAll(/^- (.+)$/gm)].map(([,line])=>({
        title:line.replace(/^✅\s*/,'').trim(),markedComplete:line.startsWith('✅'),
      }));
      return {title:heading.replace(/\s*✅$/,'').trim(),markedComplete:heading.endsWith('✅'),items:rows};
    });
  if (!packages.length||!roadmap.length)throw new Error('Missing framework source evidence');
  return {schemaVersion:1,packages,changesets:{access:config.access,baseBranch:config.baseBranch,fixed,pending},roadmap};
}
if(import.meta.main){
  const source=JSON.stringify(frameworkReleaseEvidence(),null,2)+'\n';
  if(process.argv.includes('--check')){
    if(text(out)!==source)throw new Error('Regenerate framework release evidence with node tools/framework-evidence.mjs');
  }else writeFileSync(out,source);
}
