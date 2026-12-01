import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { generateDashboardExcel, generateMatrixExcel } from '@/lib/excelService';

const parseJsonSafe = (val, fallback = []) => {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch (e) { return fallback; }
};

// ==========================================
// 1. จัดการคำสั่ง GET ทั้งหมด
// ==========================================
export async function GET(request, context) {
  const { slug } = await context.params;
  const route = slug.join('/');
  const { searchParams } = new URL(request.url);

  try {
    // GET /api/cycletime/health
    if (route === 'health') {
      await pool.query('SELECT 1');
      return NextResponse.json({ status: 'ok', database: 'connected' });
    }

    // GET /api/cycletime/initial-config
    if (route === 'initial-config') {
      const [masters] = await pool.query('SELECT line, model, cavity, routing_json FROM config_master');
      let lineModelMap = {}, modelRoutingMap = {}, modelCavityMap = {}, lines = [];

      for (const row of masters) {
        const l = (row.line || '').trim();
        const m = (row.model || '').trim();
        const c = parseInt(row.cavity) || 1;
        if (l) {
          if (!lineModelMap[l]) { lineModelMap[l] = []; lines.push(l); }
          if (m && !lineModelMap[l].find(x => x.model === m)) {
            lineModelMap[l].push({ model: m, takt: 0 });
          }
        }
        if (m) {
          modelCavityMap[m] = c;
          modelRoutingMap[m] = parseJsonSafe(row.routing_json, []);
        }
      }

      const [logs] = await pool.query('SELECT DISTINCT model, session_tag FROM log_time_study WHERE model IS NOT NULL AND session_tag IS NOT NULL');
      let modelSessionMap = {};
      for (const row of logs) {
        const m = row.model.trim();
        const s = row.session_tag.trim();
        if (m && s) {
          if (!modelSessionMap[m]) modelSessionMap[m] = [];
          if (!modelSessionMap[m].includes(s)) modelSessionMap[m].push(s);
        }
      }

      return NextResponse.json({
        lines: [...new Set(lines)],
        lineModelMap,
        modelRoutingMap,
        modelCavityMap,
        modelSessionMap,
        isStaff: true,
        currentUser: 'local-admin@company.com'
      });
    }

    // GET /api/cycletime/master
    if (route === 'master') {
      const [rows] = await pool.query('SELECT line, model, cavity, routing_json FROM config_master ORDER BY model ASC');
      return NextResponse.json(rows.map(r => ({
        line: r.line,
        model: r.model,
        cavity: r.cavity,
        routingStr: typeof r.routing_json === 'string' ? r.routing_json : JSON.stringify(r.routing_json || [])
      })));
    }

    // GET /api/cycletime/completed-stations
    if (route === 'completed-stations') {
      const model = (searchParams.get('model') || '').trim();
      const sessionTag = (searchParams.get('sessionTag') || '').trim();
      const [rows] = await pool.query(
        'SELECT DISTINCT station FROM log_time_study WHERE model = ? AND session_tag = ? AND station IS NOT NULL',
        [model, sessionTag]
      );
      return NextResponse.json(rows.map(r => r.station.trim()));
    }

    // GET /api/cycletime/pull-data
    if (route === 'pull-data') {
      const stationName = searchParams.get('stationName');
      const excludeModel = searchParams.get('excludeModel');
      const excludeSession = searchParams.get('excludeSession');
      const getBaseModelName = (name) => (name ? name.split('(')[0].trim().toUpperCase() : '');
      const targetBaseModel = getBaseModelName(excludeModel);

      const [rows] = await pool.query('SELECT * FROM log_time_study WHERE station = ? ORDER BY id DESC', [stationName]);
      let results = [], seenKeys = new Set();

      for (const r of rows) {
        if (r.model === excludeModel && r.session_tag === excludeSession) continue;
        if (getBaseModelName(r.model) === targetBaseModel) {
          const key = `${r.model}_${r.session_tag}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            const rData = [r.r1, r.r2, r.r3, r.r4, r.r5, r.r6, r.r7, r.r8, r.r9, r.r10].map(v => (v !== null ? parseFloat(v) : ''));
            results.push({
              model: r.model,
              session: r.session_tag,
              totalCT: parseFloat(r.total_ct) || 0,
              r: rData,
              remarks: parseJsonSafe(r.remarks_json, []),
              operator: r.operator || '',
              checker: r.checker || ''
            });
          }
        }
      }
      return NextResponse.json(results);
    }

    // GET /api/cycletime/matrix
    if (route === 'matrix') {
      const [rows] = await pool.query('SELECT * FROM summary_matrix ORDER BY id ASC');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const data = rows.map(r => {
        const d = new Date(r.timestamp);
        const ts = `${String(d.getDate()).padStart(2, '0')}-${months[d.getMonth()]}-${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return {
          timestamp: ts, model: r.model || '-', session: r.session_tag || '-',
          station: r.station || '-', progress: r.progress || '0%',
          totalModelCT: parseFloat(r.total_model_ct) || 0, bottleneck: r.bottleneck || '-',
          avgCT: parseFloat(r.avg_cycle_time) || 0,
          r1: r.r1, r2: r.r2, r3: r.r3, r4: r.r4, r5: r.r5,
          r6: r.r6, r7: r.r7, r8: r.r8, r9: r.r9, r10: r.r10,
          operator: r.operator || '-', checker: r.checker || '-', line: r.line || '-'
        };
      });
      return NextResponse.json({ success: true, data });
    }

    return NextResponse.json({ error: 'API route not found' }, { status: 404 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// ==========================================
// 2. จัดการคำสั่ง POST ทั้งหมด
// ==========================================
export async function POST(request, context) {
  const { slug } = await context.params;
  const route = slug.join('/');

  try {
    const body = await request.json();

    // POST /api/cycletime/update-model-config
    if (route === 'update-model-config') {
      const { line, model, cavity, routingArray } = body;
      const routingStr = JSON.stringify(routingArray || []);
      const [rows] = await pool.query('SELECT id FROM config_master WHERE model = ?', [model]);
      if (rows.length > 0) {
        await pool.query('UPDATE config_master SET cavity = ?, routing_json = ?, timestamp = NOW() WHERE model = ?', [cavity, routingStr, model]);
      } else {
        await pool.query('INSERT INTO config_master (line, model, cavity, routing_json) VALUES (?, ?, ?, ?)', [line || '-', model, cavity, routingStr]);
      }
      return NextResponse.json({ success: true });
    }

    // POST /api/cycletime/manage-config
    if (route === 'manage-config') {
      const { action, type, line, value } = body;
      if (action === 'add' && type === 'Model') {
        const [rows] = await pool.query('SELECT id FROM config_master WHERE model = ?', [value.trim()]);
        if (rows.length > 0) return NextResponse.json({ success: true, message: 'Model already exists' });
        await pool.query('INSERT INTO config_master (line, model, cavity, routing_json) VALUES (?, ?, 1, ?)', [line || '-', value.trim(), '[]']);
        return NextResponse.json({ success: true });
      } else if (action === 'delete' && type === 'Model') {
        await pool.query('DELETE FROM config_master WHERE model = ?', [value.trim()]);
        return NextResponse.json({ success: true });
      }
      return NextResponse.json({ success: false, message: 'Invalid Action' });
    }

    // POST /api/cycletime/master
    if (route === 'master') {
      const { oldModelName, line, model, cavity, routingStr } = body;
      const searchModel = (oldModelName || model).trim().toUpperCase();
      const [existing] = await pool.query('SELECT id FROM config_master WHERE model = ?', [searchModel]);

      if (existing.length > 0) {
        await pool.query('UPDATE config_master SET line = ?, model = ?, cavity = ?, routing_json = ?, timestamp = NOW() WHERE id = ?', [line, model, cavity, routingStr, existing[0].id]);
      } else {
        const [dup] = await pool.query('SELECT id FROM config_master WHERE model = ?', [model.trim().toUpperCase()]);
        if (dup.length > 0) return NextResponse.json({ success: false, message: 'Model Name already exists!' });
        await pool.query('INSERT INTO config_master (line, model, cavity, routing_json) VALUES (?, ?, ?, ?)', [line, model, cavity, routingStr]);
      }
      return NextResponse.json({ success: true });
    }

    // POST /api/cycletime/time-study
    if (route === 'time-study') {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const rounds = [], remarks = [];
        for (let i = 0; i < 10; i++) {
          const item = (body.cycles && body.cycles[i]) ? body.cycles[i] : {};
          const ct = parseFloat(item.cycleTime);
          rounds.push(isNaN(ct) ? 0 : ct);
          remarks.push(item.remark ? item.remark.toString().trim() : '');
        }

        await conn.query(
          `INSERT INTO log_time_study 
          (session_tag, line, model, station, cavity, total_ct, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, remarks_json, operator, checker)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            body.sessionTag || '', body.line || '-', body.model || '', body.station || '',
            parseInt(body.cavity) || 1, parseFloat(body.totalCycle) || 0,
            ...rounds, JSON.stringify(remarks), body.operator || '', body.checker || ''
          ]
        );

        const model = (body.model || '').trim();
        const sessionTag = (body.sessionTag || '').trim();
        const station = (body.station || '').trim();
        const payloadLine = (body.line || '-').trim();
        const avgCt = parseFloat(body.totalCycle) || 0;
        const op = body.operator || '-';
        const chk = body.checker || '-';

        if (model && sessionTag && station) {
          const [configRows] = await conn.query('SELECT routing_json FROM config_master WHERE model = ?', [model]);
          let totalRequiredStations = [];
          if (configRows.length > 0) {
            const routingArr = parseJsonSafe(configRows[0].routing_json, []);
            routingArr.forEach(mSt => {
              if (mSt.subs && Array.isArray(mSt.subs)) {
                mSt.subs.forEach(sSt => totalRequiredStations.push(`${mSt.name} (${sSt.name})`));
              }
            });
          }
          if (totalRequiredStations.length === 0) totalRequiredStations.push(station);

          let [sessionRows] = await conn.query('SELECT * FROM summary_matrix WHERE model = ? AND session_tag = ?', [model, sessionTag]);
          if (sessionRows.length === 0) {
            for (const st of totalRequiredStations) {
              await conn.query(
                'INSERT INTO summary_matrix (model, session_tag, station, progress, operator, checker, line) VALUES (?, ?, ?, "0%", "-", "-", "-")',
                [model, sessionTag, st]
              );
            }
            [sessionRows] = await conn.query('SELECT * FROM summary_matrix WHERE model = ? AND session_tag = ?', [model, sessionTag]);
          }

          let targetRow = sessionRows.find(r => r.station === station && (r.line || '').trim() === payloadLine)
            || sessionRows.find(r => r.station === station && (!r.line || r.line === '-' || r.line === ''));

          const roundCols = rounds.map(v => (v === 0 ? null : v));
          if (targetRow) {
            await conn.query(
              `UPDATE summary_matrix SET avg_cycle_time = ?, r1=?, r2=?, r3=?, r4=?, r5=?, r6=?, r7=?, r8=?, r9=?, r10=?, operator=?, checker=?, line=? WHERE id = ?`,
              [avgCt, ...roundCols, op, chk, payloadLine, targetRow.id]
            );
          } else {
            await conn.query(
              `INSERT INTO summary_matrix (model, session_tag, station, avg_cycle_time, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, operator, checker, line)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [model, sessionTag, station, avgCt, ...roundCols, op, chk, payloadLine]
            );
          }

          const [updatedRows] = await conn.query('SELECT * FROM summary_matrix WHERE model = ? AND session_tag = ?', [model, sessionTag]);
          let completedStationsSet = new Set(), totalCT = 0, maxCT = 0, bottleneck = '-';

          updatedRows.forEach(sr => {
            const val = parseFloat(sr.avg_cycle_time);
            if (!isNaN(val) && val > 0) {
              completedStationsSet.add(sr.station);
              totalCT += val;
              if (val > maxCT) {
                maxCT = val;
                bottleneck = `${sr.station} [Line: ${sr.line || '-'}]`;
              }
            }
          });

          const progress = Math.min(100, Math.round((completedStationsSet.size / totalRequiredStations.length) * 100)) + '%';
          await conn.query(
            'UPDATE summary_matrix SET progress = ?, total_model_ct = ?, bottleneck = ?, timestamp = NOW() WHERE model = ? AND session_tag = ?',
            [progress, totalCT.toFixed(2), bottleneck, model, sessionTag]
          );
        }

        await conn.commit();
        return NextResponse.json({ success: true });
      } catch (err) {
        await conn.rollback();
        return NextResponse.json({ success: false, message: 'Backend Error: ' + err.message });
      } finally {
        conn.release();
      }
    }

    // POST /api/cycletime/dashboard
    if (route === 'dashboard') {
      const { modelName, lineName, targetSessionTags } = body;
      const [rawData] = await pool.query('SELECT * FROM log_time_study WHERE model = ?', [(modelName || '').trim()]);

      let tempStationGroups = {}, availableSessions = new Set(), availableLines = new Set();
      rawData.forEach(r => {
        const sTag = (r.session_tag || 'Default Version').trim();
        const sLine = (r.line || '-').trim();
        if (sTag) availableSessions.add(sTag);
        if (sLine && sLine !== '-') availableLines.add(sLine);
      });

      const arrSessions = Array.from(availableSessions).reverse();
      const arrLines = Array.from(availableLines).sort();
      const activeSessions = (targetSessionTags && targetSessionTags.length > 0) ? targetSessionTags : (arrSessions.length > 0 ? [arrSessions[0]] : []);
      const activeLine = lineName || 'ALL';

      rawData.forEach(r => {
        const rTag = (r.session_tag || 'Default Version').trim();
        const rLine = (r.line || '-').trim();
        if ((activeSessions.includes(rTag) || activeSessions.includes('ALL')) && (activeLine === 'ALL' || rLine === activeLine)) {
          const stNameFull = r.station.trim();
          let mainSt = stNameFull, subSt = '-';
          const match = stNameFull.match(/^(.*?)\s*\((.*?)\)$/);
          if (match) { mainSt = match[1].trim(); subSt = match[2].trim(); }

          const rowEffCavity = parseFloat(r.cavity) || 1;
          if (!tempStationGroups[stNameFull]) {
            tempStationGroups[stNameFull] = {
              station: stNameFull, mainStation: mainSt, subStation: subSt,
              ops: new Set(), chks: new Set(),
              rValues: [[], [], [], [], [], [], [], [], [], []],
              allValidR: []
            };
          }

          if (r.operator && r.operator !== '-') tempStationGroups[stNameFull].ops.add(r.operator.trim());
          if (r.checker && r.checker !== '-') tempStationGroups[stNameFull].chks.add(r.checker.trim());

          [r.r1, r.r2, r.r3, r.r4, r.r5, r.r6, r.r7, r.r8, r.r9, r.r10].forEach((val, idx) => {
            const num = parseFloat(val);
            if (!isNaN(num) && num > 0) {
              const actualTime = num / rowEffCavity;
              tempStationGroups[stNameFull].rValues[idx].push(actualTime);
              tempStationGroups[stNameFull].allValidR.push(actualTime);
            }
          });
        }
      });

      const formatNames = (nameSet) => {
        const arr = Array.from(nameSet);
        if (arr.length === 0) return '-';
        if (arr.length <= 3) return arr.join(', ');
        return arr.slice(0, 3).join(', ') + ` (+${arr.length - 3} others)`;
      };

      const result = Object.values(tempStationGroups).map(st => {
        let trueAvg = 0, rList = [...st.allValidR];
        if (rList.length >= 3) {
          rList.sort((a, b) => a - b);
          const trimmed = rList.slice(1, -1);
          trueAvg = (trimmed.reduce((a, b) => a + b, 0) / trimmed.length).toFixed(2);
        } else if (rList.length > 0) {
          trueAvg = (rList.reduce((a, b) => a + b, 0) / rList.length).toFixed(2);
        }

        const finalR = st.rValues.map(rArr => rArr.length === 0 ? '' : parseFloat((rArr.reduce((a, b) => a + b, 0) / rArr.length).toFixed(2)));
        return {
          station: st.station, mainStation: st.mainStation, subStation: st.subStation,
          operator: formatNames(st.ops), checker: formatNames(st.chks),
          total: parseFloat(trueAvg), allRounds: st.allValidR,
          r1: finalR[0], r2: finalR[1], r3: finalR[2], r4: finalR[3], r5: finalR[4],
          r6: finalR[5], r7: finalR[6], r8: finalR[7], r9: finalR[8], r10: finalR[9]
        };
      });

      const nowStr = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      return NextResponse.json({
        data: result, lastUpdated: nowStr, panelCavity: '-',
        availableSheets: arrSessions, availableLines: arrLines,
        activeSessions, activeLine
      });
    }

    // POST /api/cycletime/export/dashboard และ export/matrix (รอไฟล์ excelService.js)
    if (route === 'export/dashboard') {
      const { buffer, filename } = await generateDashboardExcel(body);
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
        },
      });
    }

    if (route === 'export/matrix') {
      const { buffer, filename } = await generateMatrixExcel(body);
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
        },
      });
    }

    return NextResponse.json({ error: 'API route not found' }, { status: 404 });
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

// ==========================================
// 3. จัดการคำสั่ง DELETE ทั้งหมด
// ==========================================
export async function DELETE(request, context) {
  const { slug } = await context.params;
  try {
    // DELETE /api/cycletime/master/:modelName
    if (slug[0] === 'master' && slug[1]) {
      const modelName = decodeURIComponent(slug[1]).trim().toUpperCase();
      const [result] = await pool.query('DELETE FROM config_master WHERE model = ?', [modelName]);
      if (result.affectedRows > 0) return NextResponse.json({ success: true });
      return NextResponse.json({ success: false, message: 'Model not found.' });
    }
    return NextResponse.json({ error: 'API route not found' }, { status: 404 });
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}