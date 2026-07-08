const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, '.tmp', 'tests');

function transpileSource(relativePath) {
  const sourcePath = path.join(root, relativePath);
  const targetPath = path.join(outDir, relativePath).replace(/\.ts$/, '.js');
  const source = fs.readFileSync(sourcePath, 'utf8').replaceAll('import.meta.env', '({})');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
    fileName: sourcePath,
  });

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, output.outputText);
}

function prepareModules() {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'package.json'), '{"type":"commonjs"}');
  fs.mkdirSync(path.join(outDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'src', 'types.js'), 'module.exports = {};');
  transpileSource(path.join('src', 'services', 'parser.ts'));
  transpileSource(path.join('src', 'services', 'api.ts'));
}

prepareModules();

const { parseThread } = require(path.join(outDir, 'src', 'services', 'parser.js'));
const { getFullImageUrl } = require(path.join(outDir, 'src', 'services', 'api.js'));

const thread = parseThread(`
  <html><body>
    <h1 id="thread_subject">Fixture title</h1>
    <div id="postlist">
      <div id="post_123">
        <div class="plhin">
          <div class="pi"><em>1</em></div>
          <div class="authi"><a class="xw1" href="home.php?mod=space&uid-42">Alice</a><em>发表于 2026-01-01</em></div>
          <div class="t_f">
            <i class="pstatus"> 本帖最后由 Alice 编辑 </i>
            <p>Hello S1</p>
          </div>
        </div>
      </div>
    </div>
  </body></html>
`, 1);

assert.equal(thread.title, 'Fixture title');
assert.equal(thread.posts.length, 1);
assert.equal(thread.posts[0].content.includes('pstatus'), false);
assert.equal(thread.posts[0].content.includes('Hello S1'), true);

assert.equal(
  getFullImageUrl('/uc_server/avatar.php?uid=42'),
  'https://stage1st.com/uc_server/avatar.php?uid=42',
);
assert.equal(
  getFullImageUrl('forum.php?mod=viewthread&tid=1'),
  'https://stage1st.com/2b/forum.php?mod=viewthread&tid=1',
);

console.log('All tests passed');
