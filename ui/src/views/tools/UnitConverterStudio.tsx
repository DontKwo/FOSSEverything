import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { NumericField } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { callApi } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface UnitOption {
  id: string;
  label: string;
  symbol: string;
}

interface UnitCategory {
  id: string;
  name: string;
  units: UnitOption[];
}

const TABS: readonly WorkspaceTab[] = [
  { id: 'standard', label: 'Standard & All Units' },
  { id: 'expression', label: 'Compound Expressions' },
];

export default function UnitConverterStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('standard');
  const [categories, setCategories] = useState<UnitCategory[]>([]);
  const [catId, setCatId] = useState<string>('length');
  const [fromUnit, setFromUnit] = useState<string>('km');
  const [toUnit, setToUnit] = useState<string>('mi');
  const [val, setVal] = useState<number>(10);
  const [sigFigs, setSigFigs] = useState<number>(7);
  const [output, setOutput] = useState<string>('');
  const [meta, setMeta] = useState<{ dim?: string; si?: string }>({});
  const [tableRows, setTableRows] = useState<Array<{ unit: string; symbol: string; label: string; result: string }>>([]);
  const [expr, setExpr] = useState<string>('100 km / 2 hr');
  const [exprTarget, setExprTarget] = useState<string>('mph');
  const [exprOut, setExprOut] = useState<string>('');

  useEffect(() => {
    void callApi('units_catalog', {}).then((res) => {
      if (res.ok && Array.isArray(res.categories)) {
        setCategories(res.categories as UnitCategory[]);
      }
    });
  }, []);

  useEffect(() => {
    void callApi('units_convert', { value: val, from_unit: fromUnit, to_unit: toUnit, sig_figs: sigFigs }).then((res) => {
      if (res.ok) {
        setOutput(String(res.formula_str || res.formatted || ''));
        setMeta({ dim: String(res.dimensionality || ''), si: String(res.si_base || '') });
      }
    });
    void callApi('units_compatible_table', { value: val, from_unit: fromUnit, category_id: catId, sig_figs: sigFigs }).then((res) => {
      if (res.ok && Array.isArray(res.items)) {
        setTableRows(res.items as Array<{ unit: string; symbol: string; label: string; result: string }>);
      }
    });
  }, [val, fromUnit, toUnit, catId, sigFigs]);

  const curCat = categories.find((c) => c.id === catId) ?? categories[0];

  return (
    <ToolWorkspace toolId="unit_converter" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'standard' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <select
              value={catId}
              aria-label="Unit category"
              {...stylex.props(fossStyles.input)}
              data-testid="units.category_select"
              onChange={(e) => {
                const nextId = e.target.value;
                setCatId(nextId);
                const found = categories.find((c) => c.id === nextId);
                if (found && found.units.length >= 2) {
                  setFromUnit(found.units[0].id);
                  setToUnit(found.units[1].id);
                }
              }}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <NumericField id="units.val" ariaLabel="Input value" step={0.5} value={val} onChange={setVal} />

            <select value={fromUnit} onChange={(e) => setFromUnit(e.target.value)} aria-label="From unit" {...stylex.props(fossStyles.input)} data-testid="units.from_select">
              {(curCat?.units || []).map((u) => (
                <option key={u.id} value={u.id}>{u.label} ({u.symbol})</option>
              ))}
            </select>

            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="units.swap_btn" onClick={() => { const a = fromUnit; setFromUnit(toUnit); setToUnit(a); }}>
              Swap
            </button>

            <select value={toUnit} onChange={(e) => setToUnit(e.target.value)} aria-label="To unit" {...stylex.props(fossStyles.input)} data-testid="units.to_select">
              {(curCat?.units || []).map((u) => (
                <option key={u.id} value={u.id}>{u.label} ({u.symbol})</option>
              ))}
            </select>

            <NumericField id="units.sigfigs" ariaLabel="Significant Digits" min={2} max={12} value={sigFigs} onChange={setSigFigs} />
          </div>

          <div {...stylex.props(fossStyles.surfaceCard, fossStyles.rowBetween)}>
            <strong {...stylex.props(fossStyles.resultText)} data-testid="units.result">{output}</strong>
            <span {...stylex.props(fossStyles.badge)}>Dim: {meta.dim || ''} | SI: {meta.si || ''}</span>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>All Compatible Units in {curCat?.name || catId}</strong>
            {tableRows.map((r) => (
              <div key={r.unit} {...stylex.props(fossStyles.rowBetween)}>
                <span>{r.label} ({r.symbol})</span>
                <span {...stylex.props(fossStyles.mono)}>{r.result}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="units.expr_input" value={expr} onChange={(e) => setExpr(e.target.value)} placeholder="e.g. 100 km / 2 hr" aria-label="Compound expression" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <input type="text" data-testid="units.expr_target" value={exprTarget} onChange={(e) => setExprTarget(e.target.value)} placeholder="Target unit (e.g. mph, m_s)" aria-label="Target unit" {...stylex.props(fossStyles.input)} />
            <button type="button" data-testid="units.expr_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void callApi('units_expression', { expression: expr, target_unit: exprTarget, sig_figs: sigFigs }).then((r) => setExprOut(r.ok ? String(r.formula_str) : String(r.error)))}>
              Evaluate
            </button>
          </div>
          {exprOut ? <strong {...stylex.props(fossStyles.resultText)}>{exprOut}</strong> : null}
        </div>
      )}
    </ToolWorkspace>
  );
}
