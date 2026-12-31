import { useState } from "preact/hooks";
import { plain } from "../lib/shared";
import type { Option } from "../lib/types";
import { Icon } from "./ui";

// « typed » : ce qui est écrit sans avoir touché « Ajouter » compte aussi à l'enregistrement.
export type Choice = Option & { typed: string };
const NAMES = ["Taille", "Teinte", "Couleur", "Calibre", "Diamètre", "Longueur", "Conicité", "Modèle", "Goût"];

// « S, M, L » donne trois choix, mais « 0,5 mm » reste entier.
const split = (s: string) => s.replace(/(\d),(?=\d)/g, "$1\u0001").split(/[,;\n]/).map((v) => v.replace(/\u0001/g, ",").trim()).filter(Boolean);
export function withTyped(c: Choice): Option {
  const values = [...c.values];
  for (const v of split(c.typed)) if (!values.some((x) => plain(x) === plain(v))) values.push(v);
  return { name: c.name.trim(), values };
}

function Card({ value, onChange, onRemove }: { value: Choice; onChange: (c: Partial<Choice>) => void; onRemove: () => void }) {
  const [other, setOther] = useState(!!value.name && !NAMES.includes(value.name));
  const add = () => onChange({ values: withTyped(value).values, typed: "" });
  const what = value.name.trim().toLowerCase();
  return (
    <div class="choice">
      <div class="choice-top"><label class="field"><span>Le client choisit</span>
        <select value={other ? "autre" : value.name} onChange={(e) => { const v = e.currentTarget.value; setOther(v === "autre"); onChange({ name: v === "autre" ? "" : v }); }}>
          <option value="">Choisir dans la liste</option>{NAMES.map((n) => <option key={n} value={n}>{n}</option>)}<option value="autre">Autre chose</option>
        </select></label>
        <button type="button" class="round" aria-label="Retirer ce choix" onClick={() => { if (!value.values.length || confirm("Retirer ce choix du produit ?")) onRemove(); }}><Icon name="close" /></button></div>
      {other && <label class="field"><span>Quoi ?</span><input value={value.name} maxLength={40} autocomplete="off" placeholder="Par exemple : Forme" onInput={(e) => onChange({ name: e.currentTarget.value })} /></label>}
      <div class="field"><span>{what ? `Possibilités pour « ${what} »` : "Possibilités"}</span>
        {value.values.length > 0 && <ul class="values">{value.values.map((v) => <li key={v}><button type="button" aria-label={`Retirer ${v}`} onClick={() => onChange({ values: value.values.filter((x) => x !== v) })}>{v}<Icon name="close" /></button></li>)}</ul>}
        <div class="value-add"><input value={value.typed} maxLength={200} autocomplete="off" enterkeyhint="done" aria-label="Nouvelle possibilité" placeholder={what === "teinte" ? "Par exemple : A2" : what === "taille" ? "Par exemple : S" : "Écrire une possibilité"}
          onInput={(e) => onChange({ typed: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <button type="button" class="button ghost" disabled={!value.typed.trim()} onClick={add}>Ajouter</button></div></div>
    </div>
  );
}

export function Choices({ value, onChange }: { value: Choice[]; onChange: (v: Choice[]) => void }) {
  const add = <button type="button" class="button ghost pick" onClick={() => onChange([...value, { name: "", values: [], typed: "" }])}><Icon name="plus" />{value.length ? "Ajouter un autre choix" : "Ajouter une taille, une teinte…"}</button>;
  return (
    <fieldset class="choices"><legend>Tailles, teintes…</legend>
      {!value.length && <p class="hint">Seulement si le client doit choisir avant de commander. Sinon, laissez vide.</p>}
      {value.map((c, i) => <Card key={i} value={c} onChange={(x) => onChange(value.map((y, j) => (j === i ? { ...y, ...x } : y)))} onRemove={() => onChange(value.filter((_, j) => j !== i))} />)}
      {add}
    </fieldset>
  );
}
