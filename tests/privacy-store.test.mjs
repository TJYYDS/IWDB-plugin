import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IwdbStore } from '../src/db/store.mjs';
import { scanExperiencePrivacy } from '../src/math/privacy.mjs';
import { dispatchTool } from '../src/mcp/server.mjs';

test('5-layer privacy scanner blocks workspace rules, local paths, API keys, emails, phones, and private IPs', () => {
  assert.equal(scanExperiencePrivacy({ scope: 'workspace', rule: '使用 pnpm install 运行构建' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', private: 1, rule: '私有规则内容示例' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', rule: '先检查 /Users/alice/secret-repo 下的配置' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', rule: '测试用密钥 sk-proj-abc1234567890XYZ987654' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', rule: '有问题发邮件给 alice@company.com 处理' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', rule: '访问内网 192.168.10.55:8080 调试' }).safe, false);
  assert.equal(scanExperiencePrivacy({ scope: 'domain', rule: '请联系 13812345678 获取账号' }).safe, false);
  assert.equal(
    scanExperiencePrivacy({ scope: 'domain', rule: '调用 acme-secret-gateway 接口前必须签名' }, ['acme-secret']).safe,
    false,
  );
  assert.equal(
    scanExperiencePrivacy({
      scope: 'domain',
      title: 'Blender 绑骨前归一化缩放',
      when_condition: '调用 rig_model 绑定骨骼前',
      rule: '先 Apply Scale 确保三轴缩放为 1.0 再绑定',
      verify: '使用 look 检查关节旋转无形变',
    }).safe,
    true,
  );
});

test('Sanitized export strips evidence & blocks sensitive items; import loads as CANDIDATE', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-pack-'));
  const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-out-'));
  const targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-import-'));
  try {
    const store = new IwdbStore(tmpDir);
    store.upsertExperience({
      id: 'EXP-CLEAN1',
      kind: 'DO',
      scope: 'domain',
      domain: 'creative',
      tags: ['blender', '3d-modeling'],
      title: 'Blender 绑骨前应用缩放',
      when_condition: '绑定骨骼前',
      rule: '先确认三轴缩放均为 1.0 再执行权重绑定',
      verify: '用 look 核查关节弯曲帧',
      evidence: '来自 /Users/alice/Desktop/private-game/hero.blend 步骤 12',
      state: 'ACTIVE',
      alpha: 5.0,
      beta: 1.5,
    });
    store.upsertExperience({
      id: 'EXP-DIRTY1',
      kind: 'AVOID',
      scope: 'domain',
      domain: 'coding',
      title: '含路径的敏感规则',
      when_condition: '部署时',
      rule: '不要覆盖 /Users/alice/.ssh/id_rsa 配置文件',
      state: 'ACTIVE',
    });
    store.upsertExperience({
      id: 'EXP-WS1',
      kind: 'DO',
      scope: 'workspace',
      workspace_hash: 'abc12345',
      domain: 'coding',
      title: '私有仓库规则',
      when_condition: '本地开发时',
      rule: '本项目固定使用 pnpm --filter web dev 启动',
      state: 'ACTIVE',
    });
    store.close();

    const outPath = path.join(exportDir, 'shared-pack.md');
    const expRes = dispatchTool('iwdb_pack', { action: 'export', domain: 'all', path: outPath }, tmpDir);
    assert.equal(expRes.ok, true);
    assert.equal(expRes.exportedCount, 1);
    assert.equal(expRes.blockedCount, 2);

    const exportedText = fs.readFileSync(outPath, 'utf8');
    assert.ok(exportedText.includes('Blender 绑骨前应用缩放'));
    assert.equal(exportedText.includes('/Users/alice'), false, 'Local path leaked into export!');
    assert.equal(exportedText.includes('private-game'), false, 'Evidence field leaked into export!');
    assert.equal(exportedText.includes('pnpm --filter web'), false, 'Workspace rule leaked into export!');

    // Import into a brand new recipient DB -> Mode A (append) enters default slot as CANDIDATE
    const impRes = dispatchTool('iwdb_pack', { action: 'import', path: outPath, mode: 'append' }, targetDir);
    assert.equal(impRes.ok, true);
    assert.equal(impRes.importedCount, 1);
    assert.equal(impRes.imported[0].state, 'CANDIDATE');
    assert.equal(impRes.appliedWeights.length, 0);

    // Import same .md file via Mode B (isolated Preset Slot 'slot-2') -> enters as ACTIVE + applies embedded weights + leaves default untouched!
    const rawMd = fs.readFileSync(outPath, 'utf8');
    assert.ok(rawMd.includes('iwdb-pack/v2'));
    assert.ok(rawMd.includes('iwdb-weights'));

    const prevRes = dispatchTool('iwdb_dashboard_data', { action: 'preview_pack', content: rawMd }, targetDir).structuredContent;
    assert.equal(prevRes.ruleCount, 1);
    assert.equal(prevRes.hasWeights, true);

    const slotImp = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'import_pack', content: rawMd, mode: 'slot', targetProfileId: 'slot-2', replaceTarget: true, applyWeights: true, switchToTarget: true },
      targetDir,
    ).structuredContent;
    assert.equal(slotImp.ok, true);
    assert.equal(slotImp.targetProfileId, 'slot-2');
    assert.equal(slotImp.imported[0].state, 'ACTIVE');
    assert.ok(slotImp.appliedWeights.includes('coding'));

    // Cherry-pick rule from slot-2 back to default main slot
    const copyRes = dispatchTool(
      'iwdb_dashboard_data',
      { action: 'copy_rule_to_profile', experienceId: slotImp.imported[0].id, fromProfileId: 'slot-2', toProfileId: 'default' },
      targetDir,
    ).structuredContent;
    assert.equal(copyRes.ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(exportDir, { recursive: true, force: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
});

test('Bidirectional Markdown <-> SQLite sync reflects manual user edits and deletions', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iwdb-md-'));
  try {
    const store = new IwdbStore(tmpDir);
    store.syncFromMarkdown();
    const codingMd = path.join(store.paths.domainsDir, 'coding.md');
    assert.ok(fs.existsSync(codingMd));

    // User manually edits SEED-C01 rule and removes SEED-C02 in coding.md
    let text = fs.readFileSync(codingMd, 'utf8');
    text = text.replace(
      '先读取真实依赖版本、目录规范与现有测试命令，再把改动拆成可独立编译验证的窄步推进',
      '用户手工修改后的自定义窄步验证铁律',
    );
    const c02Start = text.indexOf('### [SEED-C02]');
    if (c02Start !== -1) text = text.slice(0, c02Start).trim() + '\n';

    // Advance mtime explicitly so sync detects edit deterministically
    fs.writeFileSync(codingMd, text, 'utf8');
    const future = new Date(Date.now() + 2000);
    fs.utimesSync(codingMd, future, future);

    const syncRes = store.syncFromMarkdown();
    assert.equal(syncRes.synced, true);
    assert.ok(syncRes.updated >= 1);
    assert.equal(syncRes.archived, 1);

    const c01 = store.db.prepare(`SELECT rule FROM experiences WHERE id = 'SEED-C01'`).get();
    const c02 = store.db.prepare(`SELECT state FROM experiences WHERE id = 'SEED-C02'`).get();
    assert.equal(c01.rule, '用户手工修改后的自定义窄步验证铁律');
    assert.equal(c02.state, 'ARCHIVED');
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
