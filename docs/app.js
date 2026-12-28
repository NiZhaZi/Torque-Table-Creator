/*
 * Torque Table Creator · browser edition
 * Based on https://github.com/NiZhaZi/Torque-Table-Creator
 *
 * MIT License
 * Copyright (c) 2025 Andrew Zuo
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

function motorModel() {
  'use strict';
  const K = 30000 / Math.PI;          // P (kW) = T (N·m) × n (rpm) / K
  const HP_PER_KW = 1000 / 745.6998715822702;
  const MAX_ROWS = 100000;
  const asNumber = value => {
    const s = String(value).normalize('NFKC').trim().replace(',', '.');
    return /^(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  };
  function parse(values) {
    const [torque, power, limit, step, loss] =
      ['torque', 'power', 'limit', 'step', 'loss'].map(id => asNumber(values[id]));
    const errors = {};
    for (const [field, n] of Object.entries({torque, power})) {
      if (!(n > 0) || n > Number.MAX_SAFE_INTEGER) errors[field] = 'positive';
    }
    if (!Number.isSafeInteger(limit) || limit < 1) errors.limit = 'integer';
    if (!Number.isSafeInteger(step) || step < 1) errors.step = 'integer';
    else if (!errors.limit && step > limit) errors.step = 'stepMax';
    if (!(loss >= 0 && loss < 100)) errors.loss = 'lossRange';
    if (Object.keys(errors).length) return {errors};
    const rawBase = K * power / torque;
    // Keep an exactly aligned speed on the grid despite floating point noise.
    const nearest = Math.round(rawBase);
    const base = Math.abs(nearest - rawBase) <= 4 * Number.EPSILON * rawBase ? nearest : rawBase;
    if (!Number.isFinite(base) || base <= 0 || base > Number.MAX_SAFE_INTEGER) {
      return {errors:{power:'outOfRange'}};
    }
    // Only the inserted speed is rounded. Evaluate the knee with unrounded n.
    const extra = Number(base.toFixed(6));
    const add = Boolean(values.includeBase && base < limit && extra > 0 &&
                       extra < limit && extra % step !== 0);
    const count = 1 + Math.ceil(limit / step) + Number(add);
    if (count > MAX_ROWS) return {errors:{step:'tooMany'}};
    const hp = power * HP_PER_KW;
    return {errors, model:{torque, power, limit, step, loss, base, hp, add, extra, count}};
  }
  function at(m, rpm) {
    if (rpm <= m.base) return {rpm, torque:m.torque, power:rpm * m.torque / K};
    // Smoothstep leaves the rated power unchanged at the knee, with zero
    // slope at each end of the optional high-speed derating region.
    const s = (rpm - m.base) / (m.limit - m.base);
    const power = m.power * (1 - (m.loss / 100) * s * s * (3 - 2 * s));
    return {rpm, torque:K * power / rpm, power};
  }
  function rows(m) {
    const result = [];
    function push(rpm) {
      const knee = rpm > 0 && rpm === m.extra && m.base <= m.limit &&
                   (rpm < m.limit || m.base === m.limit);
      const point = knee ? {rpm, torque:m.torque, power:m.power} : at(m, rpm);
      point.phase = knee ? 'base' : rpm < m.base ? 'ct' : m.loss ? 'derated' : 'cp';
      result.push(point);
    }
    for (let rpm = 0; rpm < m.limit; rpm += m.step) {
      push(rpm);
      if (m.add && rpm < m.extra && m.extra < rpm + m.step) push(m.extra);
    }
    push(m.limit);
    return result;
  }
  function encode(format, m, table) {
    const pairs = table.map(p => `${p.rpm}, ${p.torque.toFixed(2)}`);
    switch (format) {
      case 'rows': return pairs.map(pair => `[${pair}],`).join('\n');
      case 'jbeam': return '"torque": [\n  ["rpm", "torque"],\n' +
                           pairs.map(pair => `  [${pair}]`).join(',\n') + '\n]';
      case 'csv': return 'rpm,torque\r\n' + pairs.map(pair => pair.replace(', ', ',')).join('\r\n') + '\r\n';
      case 'json': return `{\n  "N_rpm": ${Math.round(m.base)},\n  "hp": ${m.hp.toFixed(2)},\n  "table": [\n` +
                          pairs.map(pair => `    [${pair}]`).join(',\n') + '\n  ]\n}\n';
      default: throw new Error('Unknown file format');
    }
  }
  return {K, HP_PER_KW, MAX_ROWS, parse, at, rows, encode};
}

function motorDrawing() {
  // Axonometric cutaway. The casing, shaft and winding slots share one axis.
  const path = (d, stroke = 'var(--motor-low)', fill = 'none', w = 1) =>
    `<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="${fill}"/>`;
  const ellipse = (x,r,fill='none',stroke='var(--motor-low)',w=1) =>
    `<ellipse cx="${x}" cy="0" rx="${r*.72}" ry="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const face='var(--motor-face)', ink='var(--motor)', low='var(--motor-low)', bg='var(--panel)';
  const around = (angle, radius=56) => [radius * .72 * Math.cos(angle), radius * Math.sin(angle)];
  const p = (a,r) => around(a,r).join(' ');
  let svg = `<svg viewBox="0 0 264 174" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <g transform="translate(96 101) rotate(-17)">
    <g stroke="${low}" stroke-width=".75" stroke-dasharray="9 3 2 3" opacity=".8">
      <path d="M-95 0H166M0-79V72M86-72V69M-28-58H128M-21 58H149"/>
    </g>
    ${path('M61 35V55L68 62H110L119 55V34Z',low,face)}
    ${path('M68 62V48H119M68 56H118')}
    ${ellipse(102,44,bg,ink)}
    ${ellipse(96,50,face,ink)}
    ${ellipse(91,52,bg)}
    ${ellipse(86,55,face,ink)}
    ${path('M0 -55H86a39.6 55 0 0 1 0 110H0Z',ink,face)}`;
  for (let i=-9;i<=9;i++) {
    const a=i*Math.PI/19;
    const [x,y]=around(a,55);
    svg+=path(`M${x} ${y}h85l-2 2H${x-1.6}`,low,bg,.8);
  }
  for(const x of [65,70,78]) svg+=path(`M${x} -56a40.32 56 0 0 1 0 112`,ink);
  svg+=path('M15-54L26-68H57L72-57V-45H29L15-52Z',ink,face);
  svg+=path('M15-54L45-54L57-68M45-54L46-45M30-59h10M33-62h10',low);
  svg+=path('M-16 45V58L-9 64H26L40 58V42Z',ink,face);
  svg+=path('M-9 64V57H39M11 61H27M-15 51L-9 57',low);
  svg+=path('M0-59H8a42.48 59 0 0 1 0 118H0',ink,face);
  svg+=ellipse(0,59,face,ink,1.3)+ellipse(-1,55,bg,low)+ellipse(-1,49,face,ink,1.2)+ellipse(-1,44,bg,low);
  svg+=`<g transform="translate(-1 0) scale(.72 1)">`;
  for (let i=0;i<24;i++) {
    svg+=`<g transform="rotate(${i*15})">
      ${path('M-3.1-31.3L-4.1-43Q0-45 4.1-43L3.1-31.3Z',low,face,.6)}
      ${path('M-1.6-32V-41.3Q0-43 1.6-41.3V-32','var(--accent)','none',1.45)}
    </g>`;
  }
  svg+='</g>';
  for (let i=0;i<8;i++) {
    const a=Math.PI * (i+.5)/4, [x,y]=around(a,52.3);
    svg+=`<ellipse cx="${x-1}" cy="${y}" rx="1.5" ry="2.1" fill="${bg}" stroke="${ink}"/>`;
  }
  svg+=ellipse(-1,31,face,ink)+ellipse(-3,28,bg,low);
  svg+=`<g transform="translate(-3 0)">`;
  for (let i=0;i<12;i++){
    const a=Math.PI*i/6;
    svg+=path(`M${p(a,18)}L${p(a+.10,26)}L${p(a+.32,26)}L${p(a+.23,18)}Z`,low,face,.85);
  }
  svg+='</g>';
  svg+=ellipse(-4,18,face,ink)+ellipse(-8,16,bg,ink)+ellipse(-9,12,face,low);
  svg+=path('M-60-9H-10a6.48 9 0 0 1 0 18H-60Z',ink,face);
  svg+=path('M-59-5H-15M-59 5H-13M-43-5L-40-8H-24L-26-5',low);
  svg+=ellipse(-60,9,bg,ink)+ellipse(-60,3,face,low);
  svg+=`<path d="M-93 0H-50" stroke="${ink}" stroke-width=".7" stroke-dasharray="6 3 1 3"/></g>
    <path d="M25 34H60L75 48M196 113l16 16h33M32 30v8M235 125v8" stroke="${low}" stroke-width=".8"/>
    <g fill="${ink}"><circle cx="75" cy="48" r="1.8"/><circle cx="196" cy="113" r="1.8"/></g>
    </svg>`;
  return svg;
}

(function () {
  "use strict";
  const core = motorModel();
  if (typeof document === "undefined") {
    if (typeof module !== "undefined") module.exports = core;
    return;
  }
  // Translation columns follow the locale order below.
  const languages = ["zh-CN","en","de","es","fr","ja"];
  const messages = {
    codeEmpty: ["尚未生成 JBeam 片段","No JBeam snippet yet","Noch kein JBeam-Code","Aún no hay código JBeam","Aucun extrait JBeam","JBeam コードは未作成です"],
    codeStart: ["生成扭矩表后，在这里复制带表头的 torque 字段，粘贴到电机定义内。","Generate a table, then copy the torque field and its header into your motor definition.","Erstelle eine Tabelle und kopiere das Feld torque samt Kopfzeile in die Motordefinition.","Genera la tabla y copia el campo torque con cabecera en la definición del motor.","Générez le tableau, puis copiez le champ torque et son en-tête dans la définition du moteur.","トルク表を作成してから、ヘッダー付きの torque フィールドをコピーし、モーター定義に貼り付けます。"],
    targetHp: ["目标马力","Target power","Ziel\u00adleistung","Potencia objetivo","Puissance cible","目標馬力"],
    tools: ["工具","Tools","Werkzeuge","Herramientas","Outils","ツール"],
    manual: ["使用说明","Guide","Anleitung","Guía","Guide","使い方"],
    language: ["界面语言","Language","Sprache","Idioma","Langue","言語"],
    automatic: ["跟随浏览器","Browser language","Browsersprache","Idioma del navegador","Langue du navigateur","ブラウザーの言語"],
    light: ["切换到浅色","Switch to light mode","Helles Design","Usar tema claro","Thème clair","ライトモードに切替"],
    dark: ["切换到深色","Switch to dark mode","Dunkles Design","Usar tema oscuro","Thème sombre","ダークモードに切替"],
    inputs: ["电机参数","Motor parameters","Motordaten","Parámetros del motor","Paramètres du moteur","モーター設定"],
    reset: ["重置","Reset","Zurücksetzen","Restablecer","Réinitialiser","リセット"],
    torque: ["峰值扭矩","Peak torque","Max. Drehmoment","Par máximo","Couple maximal","最大トルク"],
    power: ["峰值功率","Peak power","Spitzen\u00adleistung","Potencia máxima","Puissance maximale","最高出力"],
    limit: ["最高转速","Maximum speed","Höchstdrehzahl","Régimen máximo","Régime maximal","最高回転数"],
    step: ["转速步长","Speed interval","Drehzahlschritt","Paso de régimen","Pas de régime","回転数の刻み"],
    loss: ["高速功率衰减","High-speed power drop","Leistungsabfall bei hoher Drehzahl","Caída de potencia a altas rpm","Baisse de puissance à haut régime","高回転域の出力低下率"],
    lossHelp: ["衰减如何计算","How power drop works","Leistungsabfall berechnen","Cálculo de la caída de potencia","Calcul de la baisse de puissance","出力低下率の計算方法"],
    addBase: ["补入基速点","Include base speed","Eckdrehzahl ergänzen","Incluir régimen base","Inclure le régime de base","基底回転数を追加"],
    generate: ["生成扭矩表","Generate table","Tabelle erstellen","Generar tabla","Générer le tableau","トルク表を作成"],
    curve: ["特性曲线","Motor curves","Kennlinien","Curvas del motor","Courbes moteur","特性曲線"],
    t: ["扭矩","Torque","Dreh\u00admoment","Par","Couple","トルク"],
    p: ["功率","Power","Leistung","Potencia","Puissance","出力"],
    expand: ["放大曲线","Enlarge chart","Diagramm vergrößern","Ampliar gráfico","Agrandir le graphique","グラフを拡大"],
    shrink: ["恢复大小","Restore chart","Diagramm verkleinern","Restaurar gráfico","Réduire le graphique","元のサイズに戻す"],
    probe: ["用方向键查看不同转速下的扭矩与功率","Use the arrow keys to inspect torque and power by speed","Mit den Pfeiltasten Drehmoment und Leistung ablesen","Usa las flechas para ver el par y la potencia","Utilisez les flèches pour lire le couple et la puissance","矢印キーでトルクと出力を確認"],
    base: ["基速","Base speed","Eck\u00addrehzahl","Régimen base","Régime de base","基底回転数"],
    horse: ["峰值马力","Peak hp","Spitzen\u00adleistung","Potencia pico","Puissance de crête","最高馬力"],
    endTorque: ["末端扭矩","Final torque","End\u00addreh\u00admoment","Par final","Couple final","終端トルク"],
    view: ["结果视图","Output view","Ausgabeansicht","Vista de resultados","Vue des résultats","出力形式"],
    table: ["扭矩表","Torque table","Drehmoment\u00adtabelle","Tabla de par","Table de couple","トルク表"],
    copy: ["复制数据行","Copy rows","Zeilen kopieren","Copiar filas","Copier les lignes","行をコピー"],
    copyCode: ["复制片段","Copy snippet","Code kopieren","Copiar código","Copier le code","コードをコピー"],
    export: ["导出","Export","Exportieren","Exportar","Exporter","書き出し"],
    empty: ["尚未生成扭矩表","No torque table yet","Noch keine Drehmomenttabelle","Aún no hay una tabla de par","Aucune table de couple","トルク表は未作成です"],
    start: ["输入峰值扭矩、峰值功率和最高转速，生成可用于 JBeam 的扭矩表。","Enter peak torque, peak power and maximum speed to generate a table for JBeam.","Gib Drehmoment, Leistung und Höchstdrehzahl ein, um eine Tabelle für JBeam zu erstellen.","Introduce el par, la potencia y el régimen máximos para generar una tabla para JBeam.","Saisissez le couple, la puissance et le régime maximaux pour générer une table pour JBeam.","最大トルク、最高出力、最高回転数を入力すると、JBeam 用のトルク表を作成できます。"],
    rpm: ["转速","Speed","Drehzahl","Régimen","Régime","回転数"],
    phase: ["工作区间","Region","Bereich","Zona","Zone","動作領域"],
    ct: ["恒扭矩","Constant torque","Konst. Drehmoment","Par constante","Couple constant","定トルク"],
    cp: ["恒功率","Constant power","Konst. Leistung","Potencia constante","Puissance constante","定出力"],
    derated: ["功率衰减","Power drop","Leistungsabfall","Caída de potencia","Baisse de puissance","出力低下"],
    prev: ["上一页","Previous page","Vorige Seite","Página anterior","Page précédente","前のページ"],
    page: ["页码","Page","Seite","Página","Page","ページ"],
    next: ["下一页","Next page","Nächste Seite","Página siguiente","Page suivante","次のページ"],
    // privacy: ["所有计算均在本地完成","All calculations run locally","Alle Berechnungen laufen lokal","Todos los cálculos se realizan en tu dispositivo","Tous les calculs sont effectués sur votre appareil","計算はすべて端末内で行われます"],
    close: ["关闭","Close","Schließen","Cerrar","Fermer","閉じる"],
    manualCopy: ["选中并复制以下内容","Select and copy the text","Text auswählen und kopieren","Selecciona y copia el texto","Sélectionnez et copiez le texte","テキストを選択してコピー"],
    copied: ["已复制 {0} 行数据","Copied {0} rows","{0} Zeilen kopiert","Se copiaron {0} filas","{0} lignes copiées","{0} 行をコピーしました"],
    copiedCode: ["已复制 JBeam 片段","JBeam snippet copied","JBeam-Code kopiert","Código JBeam copiado","Code JBeam copié","JBeam コードをコピーしました"],
    ready: ["已生成 {0} 个采样点","Generated {0} points","{0} Punkte erzeugt","Se generaron {0} puntos","{0} points générés","{0} 点を作成しました"],
    diagram: ["恒扭矩与恒功率原理图","Constant torque and constant power schematic","Schema für konstantes Drehmoment und konstante Leistung","Esquema de par y potencia constantes","Schéma du couple et de la puissance constants","定トルクおよび定出力の模式図"],
    schematic: ["原理示意","Schematic","Schema","Esquema","Schéma","模式図"],
    positive: ["请将{0}设为大于 0 的数值。","Enter a positive number for {0}.","Für „{0}“ bitte eine positive Zahl eingeben.","Introduce un número positivo en «{0}».","Saisissez un nombre positif pour « {0} ».","{0}には正の数値を入力してください。"],
    integer: ["请将{0}设为正整数。","Enter a positive integer for {0}.","Für „{0}“ bitte eine positive ganze Zahl eingeben.","Introduce un entero positivo en «{0}».","Saisissez un entier positif pour « {0} ».","{0}には正の整数を入力してください。"],
    stepMax: ["步长不能大于最高转速。","The interval cannot exceed maximum speed.","Die Schrittweite darf die Höchstdrehzahl nicht überschreiten.","El paso no puede superar el régimen máximo.","Le pas ne peut pas dépasser le régime maximal.","刻みは最高回転数以下にしてください。"],
    lossRange: ["衰减比例应大于等于 0%，小于 100%。","Power drop must be at least 0% and less than 100%.","Der Abfall muss mindestens 0 % und kleiner als 100 % sein.","La caída debe ser igual o superior al 0 % e inferior al 100 %.","La baisse doit être comprise entre 0 % inclus et 100 % exclu.","出力低下率は 0% 以上、100% 未満で指定してください。"],
    tooMany: ["采样点超过 {1} 个，请增大步长。","More than {1} points. Increase the interval.","Mehr als {1} Punkte. Bitte die Schrittweite erhöhen.","Hay más de {1} puntos. Aumenta el paso.","Plus de {1} points. Augmentez le pas.","{1} 点を超えています。刻みを大きくしてください。"],
    outOfRange: ["计算结果超出数值范围，请检查输入。","Result out of range. Check the inputs.","Ergebnis außerhalb des Zahlenbereichs. Bitte Eingaben prüfen.","Resultado fuera de rango. Revisa los datos.","Résultat hors limites. Vérifiez les valeurs.","計算範囲を超えています。入力値を確認してください。"],
    never: ["基速超过最高转速。全程保持峰值扭矩，实际最高功率为 {0} kW（{1} hp），不会发生高速衰减。","Base speed exceeds maximum speed. Torque stays constant. The motor reaches {0} kW ({1} hp) with no power drop.","Die Eckdrehzahl liegt über der Höchstdrehzahl. Das Drehmoment bleibt konstant. Maximal erreichbar sind {0} kW ({1} hp) ohne Leistungsabfall.","El régimen base supera al máximo. El par se mantiene constante. Se alcanzan {0} kW ({1} hp) sin caída de potencia.","Le régime de base dépasse le régime maximal. Le couple reste constant. Le moteur atteint {0} kW ({1} hp) sans baisse de puissance.","基底回転数が最高回転数を超えています。全域でトルクは一定で、実際の最高出力は {0} kW（{1} hp）です。出力低下率は適用されません。"],
    math: ["扭矩与功率","Torque and power","Drehmoment und Leistung","Par y potencia","Couple et puissance","トルクと出力"],
    mathText: ["输入电机轴端的峰值扭矩（N·m）与机械功率（kW）。从静止到基速，扭矩恒定，功率随转速线性增长。超过基速后，功率恒定，扭矩与转速成反比。","Enter peak shaft torque in N·m and mechanical power in kW. Up to base speed, torque is constant and power rises linearly from zero. Above base speed, power is constant and torque falls in inverse proportion to speed.","Gib das maximale Drehmoment in N·m und die mechanische Leistung in kW an der Motorwelle ein. Bis zur Eckdrehzahl bleibt das Drehmoment konstant und die Leistung steigt linear. Danach bleibt die Leistung konstant und das Drehmoment sinkt umgekehrt proportional zur Drehzahl.","Introduce el par máximo del eje en N·m y la potencia mecánica en kW. Hasta el régimen base, el par es constante y la potencia crece linealmente desde cero. Después, la potencia se mantiene y el par es inversamente proporcional al régimen.","Saisissez le couple maximal à l’arbre en N·m et la puissance mécanique en kW. Jusqu’au régime de base, le couple reste constant et la puissance augmente linéairement. Au-delà, la puissance reste constante et le couple décroît en proportion inverse du régime.","軸の最大トルク（N·m）と機械出力（kW）を入力します。基底回転数まではトルクが一定で、出力はゼロから直線的に増加します。それ以降は出力が一定になり、トルクは回転数に反比例します。"],
    lossText: ["设为 0% 即严格恒功率。设为正值后，功率从基速起平滑下降，在最高转速达到设定的降幅。若 s 为该区间内的相对转速（0 到 1），则当前降幅为设定值乘以 s²(3−2s)。","Set 0% for constant power. A positive value gradually reduces power from base speed to the chosen drop at maximum speed. For relative speed s from 0 to 1 in that region, the drop is the selected percentage times s²(3−2s).","Bei 0 % bleibt die Leistung konstant. Sonst nimmt sie ab der Eckdrehzahl sanft ab und erreicht bei Höchstdrehzahl den eingestellten Abfall. Für die relative Drehzahl s von 0 bis 1 beträgt der Abfall den gewählten Prozentsatz mal s²(3−2s).","Con 0 % la potencia es constante. Un valor positivo la reduce gradualmente desde el régimen base hasta alcanzar la caída indicada al régimen máximo. Si s varía de 0 a 1 en ese tramo, la caída es el porcentaje elegido por s²(3−2s).","À 0 %, la puissance reste constante. Sinon, elle diminue progressivement à partir du régime de base et atteint la baisse choisie au régime maximal. Pour un régime relatif s de 0 à 1 sur cet intervalle, la baisse vaut le pourcentage choisi multiplié par s²(3−2s).","0% では出力が一定です。正の値にすると基底回転数から滑らかに出力が下がり、最高回転数で指定した低下率に達します。この区間を 0〜1 で表す相対回転数を s とすると、低下率は設定値 × s²(3−2s) です。"],
    sampling: ["采样与读数","Sampling and inspection","Stützpunkte und Werte","Muestreo y lectura","Échantillonnage et lecture","サンプリングと読み取り"],
    sampleText: ["曲线显示理论值。移动指针或用方向键读数，点击图例可隐藏曲线。表格始终包含 0 和最高转速。勾选基速点会额外保留区间内的转折点，最多保留 6 位小数。若游戏对表格做线性插值，减小步长可减小偏差。","The chart shows the theoretical curves. Move the pointer or use the arrow keys to inspect values. Click a legend entry to hide it. Both endpoints are included. The optional base-speed row keeps up to six decimal places. Smaller intervals reduce errors from linear interpolation in the game.","Die Kurven zeigen theoretische Werte. Mit Maus oder Pfeiltasten ablesen und per Legende ausblenden. Beide Endpunkte sind enthalten. Die optionale Eckdrehzahl hat bis zu sechs Nachkommastellen. Kleinere Schritte verringern Fehler bei linearer Interpolation im Spiel.","Las curvas muestran valores teóricos. Usa el puntero o las flechas para ver valores y la leyenda para ocultar curvas. Se incluyen ambos extremos. El régimen base opcional conserva hasta seis decimales. Un paso menor reduce el error de interpolación lineal en el juego.","Les courbes sont théoriques. Utilisez le pointeur ou les flèches pour lire les valeurs et la légende pour masquer une courbe. Les deux extrémités sont incluses. Le régime de base facultatif conserve jusqu’à six décimales. Un pas plus petit réduit l’erreur d’interpolation linéaire dans le jeu.","グラフは理論値です。ポインターや矢印キーで値を確認し、凡例で曲線の表示を切り替えます。両端の点は常に含まれます。任意の基底回転数は小数第 6 位まで保持します。刻みを小さくするとゲーム内の線形補間による誤差を抑えられます。"],
    exportText: ["扭矩表可复制所有 [rpm, torque] 数据行。JBeam 页生成带表头的 torque 字段，可粘贴到电机定义内。CSV 为两列，JSON 保留 N_rpm、hp 和 table。导出扭矩保留两位小数，数值统一使用小数点。","Copy all [rpm, torque] rows from the table. The JBeam tab provides a torque field with its header to paste into a motor definition. CSV has two columns. JSON includes N_rpm, hp and table. Exports use a decimal point and two decimal places for torque.","Alle [rpm, torque]-Zeilen aus der Tabelle kopieren. Der Reiter JBeam liefert das Feld torque mit Kopfzeile für die Motordefinition. CSV enthält zwei Spalten, JSON enthält N_rpm, hp und table. Drehmomente werden mit zwei Nachkommastellen und Dezimalpunkt exportiert.","Copia todas las filas [rpm, torque] de la tabla. JBeam genera el campo torque con cabecera para pegar en la definición del motor. El CSV tiene dos columnas. El JSON contiene N_rpm, hp y table. El par se exporta con punto y dos decimales.","Copiez toutes les lignes [rpm, torque] du tableau. L’onglet JBeam fournit le champ torque avec son en-tête à insérer dans la définition du moteur. Le CSV a deux colonnes. Le JSON contient N_rpm, hp et table. Le couple est exporté avec un point et deux décimales.","表から [rpm, torque] の全行をコピーできます。JBeam タブはモーター定義に貼り付けるヘッダー付きの torque フィールドを出力します。CSV は 2 列で、JSON は N_rpm、hp、table を含みます。トルクの出力は小数点をピリオドとし、小数第 2 位までです。"]
  };

  const $ = id => document.getElementById(id);
  const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
  const form=$('motorForm');
  const fieldIds=['torque','power','limit','step','loss'];
  const perPage=50;
  let model=null, data=[], page=1, codeView=false, attempted=false, live=false;
  let locale, languageIndex, compact, toastTimer;
  const formats=new Map();
  function getSetting(key) {
    try {return localStorage.getItem('torque-creator.'+key);} catch {return null;}
  }
  function saveSetting(key,value) {
    try {localStorage.setItem('torque-creator.'+key,value);} catch { /* Offline file storage can be disabled. */ }
  }
  function browserLanguage() {
    for(const tag of [...(navigator.languages || []), navigator.language || 'en']) {
      const match = languages.find(l=>l.split('-')[0]===tag.toLowerCase().split('-')[0]);
      if(match) return match;
    }
    return 'en';
  }
  const t = (key,...args) => messages[key][languageIndex].replace(/\{(\d+)\}/g,(_,n)=>args[n] ?? '');
  function fmt(n, min=0, max=min) {
    const key=min+'-'+max;
    if (!formats.has(key)) formats.set(key,new Intl.NumberFormat(locale,{minimumFractionDigits:min, maximumFractionDigits:max}));
    return formats.get(key).format(n);
  }
  function access(el, title) {
    el.setAttribute('aria-label',title);
    if(el.tagName==='BUTTON') el.title=title;
  }
  function toast(message) {
    clearTimeout(toastTimer);
    $('toast').hidden=false;
    $('toast').textContent=message;
    toastTimer=setTimeout(()=>{$('toast').hidden=true;},2400);
  }
  const shortLabel=matchMedia('(max-width: 720px)');
  function languageLabel() {
    $('langName').textContent=shortLabel.matches ? locale.split('-')[0].toUpperCase() :
      Array.from($('lang').options).find(o=>o.value===locale).textContent;
  }
  function theme(value) {
    document.documentElement.dataset.theme = value;
    access($('theme'),t(value==='dark'?'light':'dark'));
  }
  function applyLanguage() {
    locale=$('lang').value==='auto' ? browserLanguage() : $('lang').value;
    languageIndex=languages.indexOf(locale);
    document.documentElement.lang=locale;
    document.title=`Torque Table Creator · ${t('table')} · BeamNG.drive`;
    formats.clear();
    compact=new Intl.NumberFormat(locale,{notation:'compact',maximumFractionDigits:2});
    document.querySelectorAll('[data-t]').forEach(n=>{n.textContent=t(n.dataset.t);});
    document.querySelectorAll('[data-label]').forEach(n=>access(n,t(n.dataset.label)));
    theme(document.documentElement.dataset.theme);
    languageLabel();
    $('toast').hidden=true;
    $('loss').value=$('loss').value.replace(/[.,]/,fmt(1.1,1).slice(1,2));
    update();
  }
  $('lang').onchange=()=>{
    saveSetting('language',$('lang').value);
    applyLanguage();
  };
  window.addEventListener('languagechange',()=>{if($('lang').value==='auto') applyLanguage();});
  if (shortLabel.addEventListener) shortLabel.addEventListener('change',languageLabel);
  else shortLabel.addListener(languageLabel);
  $('theme').onclick=()=>{
    const mode = document.documentElement.dataset.theme==='dark'?'light':'dark';
    theme(mode);
    saveSetting('theme',mode);
  };


  // The empty state is a dimensionless diagram. It has no exportable samples.
  const svg = $('plot'), probe = $('probe'), tip = $('tip');
  const line = (x1,y1,x2,y2,cls) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`;
  const label = (x,y,text,anchor='middle',cls='') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${text}</text>`;
  const dot = (cx,cy,color,r=4.5) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--${color})" class="marker"/>`;
  const axisText = n => n >= 1e5 || n > 0 && n < 0.01 ? compact.format(n) : fmt(n, 0, n>100 ? 1 : 2);
  const measure = document.createElement('canvas').getContext('2d');
  function textWidth(s) {
    measure.font = '12px ' + getComputedStyle(document.body).fontFamily;
    return measure.measureText(String(s)).width;
  }
  let coords, probeSpeed = 0;
  let showT = true, showP = true;
  function clearProbe() {
    tip.hidden = true;
    $('hair')?.replaceChildren();
  }
  function draw() {
    clearProbe();
    const w = $('frame').clientWidth, h = $('frame').clientHeight;
    if (w < 80 || h < 80) return;
    const narrow = w < 420;
    const splits = narrow ? 4 : 6;
    const xMax = model?.limit ?? 1;
    const knee = model ? model.base / xMax : .36;
    const tMax = model?.torque ?? 1;
    const pMax = model ? Math.min(model.power, xMax*tMax/core.K) : 1;
    const yTicks = model ? 4 : 5;
    const levels = Array.from({length:yTicks+1}, (_,i) => i/yTicks);
    const yT = levels.map(f => model ? axisText(f*tMax) : f === 1 ? 'Tₘₐₓ' : '');
    const yP = levels.map(f => model ? axisText(f*pMax) : f === 1 ? 'Pₘₐₓ' : '');
    const margin = Math.min(w/4,Math.max(narrow?44:54,Math.max(...yT.concat(yP).map(textWidth)) + (narrow?10:18)));
    const left = margin, right = w - margin, width = right-left;
    const top = 48, bottom = h - 48, height = bottom-top;
    const x = fraction => left + width*fraction;
    const y = fraction => bottom - height*fraction;
    const bx = x(knee);
    coords = {left,right,top,bottom,width,w,h,x,y,tMax,pMax};
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('aria-label', model ? `${t('base')} ${fmt(model.base,0,2)} rpm, ${fmt(tMax,0,2)} N·m, ${fmt(pMax,0,2)} kW` : t('diagram'));
    let content = `<defs><pattern id="stripes" patternUnits="userSpaceOnUse" width="7" height="7">
      <path d="M-1 1L1-1M0 7L7 0M6 8L8 6" stroke="var(--accent)" stroke-width=".8" opacity=".22"/>
      </pattern></defs>`;
    // Independent torque and power scales meet at the analytical base speed.
    for (let i=0;i<=splits;i++){
      const tx = x(i/splits);
      content += line(tx,top,tx,bottom, i===0 ? 'axis' : 'grid');
    }
    levels.forEach((f,i)=>{
      const ty=y(f);
      content+=line(left,ty,right,ty,f===0?'axis':'grid');
      if(showT) content+=label(left-8,ty+4,yT[i],'end');
      if(showP) content+=label(right+8,ty+4,yP[i],'start');
    });
    if (showT) content+=label(left-8,top-20,'N·m','end','base-text');
    if (showP) content+=label(right+8,top-20,'kW','start','base-text');
    function region(a,b,s){
      if ((b-a)*width > textWidth(s)+12) content+=label(x((a+b)/2),top-20,s);
    }
    region(0, Math.min(1,knee), t('ct'));
    if(knee<1) region(knee,1,t(model?.loss?'derated':'cp'));
    const baseCaption=t('base');
    if(knee>0 && knee<1) {
      content+=line(bx,top-8,bx,bottom,'base-line');
      if(!model && width>110) content+=label(bx,bottom+20,baseCaption,'middle','base-text');
    }
    if (model) {
      const maxDivisions = Math.min(splits, Math.max(1, Math.floor(width/(textWidth(axisText(xMax))+22))));
      const divisions = Math.min(xMax,maxDivisions);
      for (let j=0;j<=divisions;j++) {
        const n = Math.round(j*xMax/divisions);
        content+=label(x(n/xMax),bottom+20,axisText(n));
      }
      content+=label((left+right)/2,bottom+39,`${t('rpm')} (rpm)`);
    } else {
      content+=label(left,bottom+20,'0','middle')+label(right,bottom+20,'rpm','end');
      content+=label((left+right)/2,bottom+39,t('schematic'));
    }
    const txPoints=[], pxPoints=[];
    function point(f) {
      const sample = model ? core.at(model, xMax*f) : null;
      const tNorm = model ? sample.torque/tMax : f<=knee ? 1 : knee/f;
      const pNorm = model ? sample.power/pMax : f<=knee ? f/knee : 1;
      const sx = x(f).toFixed(3);
      txPoints.push(`${sx} ${y(tNorm).toFixed(3)}`);
      pxPoints.push(`${sx} ${y(pNorm).toFixed(3)}`);
    }
    point(0);
    if(knee<1) {
      point(knee);
      const n = Math.max(160,Math.ceil(width*(1-knee)));
      // Quadratic spacing samples the reciprocal curve densely near the knee.
      for(let i=1;i<n;i++) point(knee+(1-knee)*(i/n)**2);
    }
    point(1);
    const tPath = 'M'+txPoints.join('L');
    if(showT) content+=`<path d="${tPath}L${right} ${bottom}H${left}Z" fill="url(#stripes)"/>`;
    if(showP) content+=`<path class="series power" d="M${pxPoints.join('L')}"/>`;
    if(showT) content+=`<path class="series torque" d="${tPath}"/>`;
    if(knee<=1) content+=`<circle cx="${bx}" cy="${top}" r="5" fill="var(--panel)" stroke="var(--${showT?'accent':'power'})" stroke-width="2.5"/>`;
    svg.innerHTML = content + '<g id="hair"></g>';
    probe.hidden = !model;
    if (model) {
      Object.assign(probe.style,{left:left+'px', top:top+'px', width:width+'px',height:height+'px'});
      probe.setAttribute('aria-valuemin','0');
      probe.setAttribute('aria-valuemax',String(xMax));
      readPoint(Math.min(probeSpeed,xMax),false);
    }
  }
  function readPoint(rpm, display=true) {
    if(!model || !coords) return;
    probeSpeed = clamp(rpm,0,model.limit);
    const p = core.at(model,probeSpeed);
    const {w,x,y,top,bottom,pMax,tMax} = coords;
    const cx=x(p.rpm/model.limit), ty=y(p.torque/tMax), py=y(p.power/pMax);
    const speed = fmt(p.rpm,0,2)+' rpm', torque=fmt(p.torque,2)+' N·m', power=fmt(p.power,2)+' kW';
    probe.setAttribute('aria-valuenow',String(p.rpm));
    probe.setAttribute('aria-valuetext',`${speed}, ${torque}, ${power}`);
    if(!display) return;
    $('hair').innerHTML = line(cx,top-6,cx,bottom,'axis')+
      (showP ? dot(cx,py,'power') : '') + (showT ? dot(cx,ty,'accent') : '');
    tip.innerHTML=`<strong>${speed}</strong>`+
      (showT?`<div class="torque-text"><span>${t('t')}</span><b>${torque}</b></div>`:'')+
      (showP?`<div><span>${t('p')}</span><b>${power}</b></div>`:'');
    tip.hidden=false;
    const offset = cx+tip.offsetWidth+16>w ? cx-tip.offsetWidth-16 : cx+16;
    tip.style.left = clamp(offset,4,Math.max(w-tip.offsetWidth-4,4))+'px';
    tip.style.top = top+12+'px';
  }
  function pointer(e) {
    if(!model) return;
    const rect=probe.getBoundingClientRect();
    const px = e.clientX-rect.left;
    let n=px/rect.width*model.limit;
    if (model.base < model.limit && Math.abs(px - model.base/model.limit*rect.width) < 3) n=model.base;
    readPoint(n);
  }
  probe.addEventListener('pointermove',pointer);
  probe.addEventListener('pointerdown',pointer);
  probe.addEventListener('pointerleave',e=>{ if(e.pointerType!=='touch') clearProbe(); });
  probe.addEventListener('blur',clearProbe);
  probe.addEventListener('focus',()=>readPoint(probeSpeed));
  probe.addEventListener('keydown',e=>{
    if(!model) return;
    const step = e.shiftKey ? 1 : model.step;
    const actions = {ArrowLeft:-step,ArrowDown:-step,ArrowRight:step,ArrowUp:step,Home:-model.limit,End:model.limit};
    if(Object.hasOwn(actions,e.key)) {
      e.preventDefault();
      readPoint(probeSpeed+actions[e.key]);
    }
  });
  function updateLines() {
    $('lineT').setAttribute('aria-pressed',String(showT));
    $('lineP').setAttribute('aria-pressed',String(showP));
    draw();
  }
  $('lineT').onclick=()=>{showT=!showT;if(!showT)showP=true;updateLines();};
  $('lineP').onclick=()=>{showP=!showP;if(!showP)showT=true;updateLines();};
  function zoom(active) {
    document.body.classList.toggle('enlarged',active);
    $('zoom').setAttribute('aria-pressed',String(active));
    access($('zoom'), t(active?'shrink':'expand'));
    document.querySelectorAll('.mast,.parameters,.output,footer,#advice').forEach(el=>{el.inert=active;});
    if (active) $('curves').setAttribute('role','dialog');
    else $('curves').removeAttribute('role');
    draw();
    $('zoom').focus({preventScroll:true});
  }
  $('zoom').onclick=()=>zoom(!document.body.classList.contains('enlarged'));
  if ('ResizeObserver' in window) new ResizeObserver(draw).observe($('frame'));
  else window.addEventListener('resize',draw);
  document.fonts?.ready.then(draw);


  function view() {
    const populated = data.length > 0;
    $('copy').disabled=$('export').disabled=!populated;
    $('copyLabel').textContent=t(codeView?'copyCode':'copy');
    $('empty').hidden=populated;
    $('results').hidden=!populated;
    $('count').hidden=!populated;
    $('count').textContent=populated ? fmt(data.length) : '';
    $('dataTab').setAttribute('aria-pressed',String(!codeView));
    $('codeTab').setAttribute('aria-pressed',String(codeView));
    $('output').setAttribute('aria-labelledby',codeView?'codeTab':'dataTab');
    $('tableWrap').hidden=codeView;
    $('jbeam').hidden=!codeView;
    $('pager').hidden=codeView || data.length<=perPage;
    if(!populated) {
      $('noRows').textContent=t(codeView?'codeEmpty':'empty');
      $('noRowsText').textContent=t(codeView?'codeStart':'start');
      $('rows').replaceChildren();
      $('jbeam').textContent='';
      menu(false);
      return;
    }
    if(codeView) {
      $('jbeam').textContent=core.encode('jbeam',model,data);
      $('jbeam').scrollTop=0;
      return;
    }
    $('jbeam').textContent='';
    const pages = Math.ceil(data.length/perPage);
    page=clamp(page,1,pages);
    const start=(page-1)*perPage, end=Math.min(start+perPage,data.length);
    $('rows').innerHTML=data.slice(start,end).map((p,i)=>
      `<tr data-index="${i+start}"${p.phase==='base'?' class="at-base"':''}>`+
      `<td>${fmt(i+start+1)}</td><td>${fmt(p.rpm,0,6)}</td><td>${fmt(p.torque,2)}</td>`+
      `<td>${fmt(p.power,2)}</td><td>${t(p.phase)}</td></tr>`).join('');
    $('tableWrap').scrollTop=0;
    $('prev').disabled=page===1;
    $('next').disabled=page===pages;
    $('range').textContent=`${fmt(start+1)}–${fmt(end)} / ${fmt(data.length)}`;
    $('pages').textContent=`/ ${fmt(pages)}`;
    $('page').value=page;
  }
  $('dataTab').onclick=()=>{codeView=false;view();};
  $('codeTab').onclick=()=>{codeView=true;view();};
  $('prev').onclick=()=>{page--;view();};
  $('next').onclick=()=>{page++;view();};
  $('page').onchange=()=>{
    const n=Number($('page').value);
    if(Number.isSafeInteger(n)) page=n;
    view();
  };
  $('page').onkeydown=e=>{if(e.key==='Enter') $('page').blur();};
  $('rows').onpointerover=e=>{
    const row=e.target.closest('tr');
    if(row && e.pointerType==='mouse') readPoint(data[Number(row.dataset.index)].rpm);
  };
  $('rows').onpointerleave=clearProbe;
  function menu(open) {
    $('formats').hidden=!open;
    $('export').setAttribute('aria-expanded',String(open));
    if(open) {
      const rect=$('export').getBoundingClientRect();
      $('formats').classList.toggle('above',rect.bottom+$('formats').offsetHeight+16>innerHeight && rect.top>$('formats').offsetHeight+16);
    }
  }
  $('export').onclick=()=>menu($('formats').hidden);
  $('export').onkeydown=e=>{
    if(e.key==='ArrowDown'){
      e.preventDefault();
      menu(true);
      $('formats').firstElementChild.focus();
    }
  };
  $('formats').onkeydown=e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const direction=e.key==='ArrowDown'?1:-1;
      const buttons=[...$('formats').children];
      buttons[(buttons.indexOf(document.activeElement)+buttons.length+direction)%buttons.length].focus();
    }
  };
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('.dropdown')) menu(false);
    if(e.target!==probe) clearProbe();
    if(document.body.classList.contains('enlarged')&&!$('curves').contains(e.target)) zoom(false);
  });
  document.addEventListener('focusin',e=>{if(!e.target.closest('.dropdown')) menu(false);});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape') return;
    clearProbe();
    if(document.body.classList.contains('enlarged')) zoom(false);
    if(!$('formats').hidden){menu(false);$('export').focus();}
  });
  function manualCopy(text) {
    $('clipboard').value=text;
    $('copyBox').showModal();
    $('clipboard').select();
  }
  $('copy').onclick=async()=>{
    if(!model || !data.length) return;
    const message = codeView ? t('copiedCode') : t('copied',fmt(data.length));
    const text=core.encode(codeView?'jbeam':'rows',model,data);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const temp=document.createElement('textarea');
      temp.value=text;
      temp.className='copy-temp';
      temp.readOnly=true;
      document.body.append(temp);
      temp.select();
      let done=false;
      try{done=document.execCommand('copy');}catch{ /* Offer manual copy below. */ }
      temp.remove();
      if(!done){manualCopy(text);return;}
      $('copy').focus({preventScroll:true});
    }
    toast(message);
  };
  $('formats').onclick=e=>{
    const format=e.target.closest('button')?.dataset.format;
    if(!format||!model||!data.length)return;
    const mime={csv:'text/csv',json:'application/json',jbeam:'text/plain'}[format];
    const blob=new Blob([core.encode(format,model,data)],{type:mime+';charset=utf-8'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=`torque_${model.torque}Nm_${model.power}kW_${model.limit}rpm.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    menu(false);
    $('export').focus({preventScroll:true});
  };
  function help(section) {
    const d=$('guide');
    d.showModal();
    d.scrollTop = section ? $('lossTitle').offsetTop-20 : 0;
  }
  $('manual').onclick=()=>help(false);
  $('whyLoss').onclick=()=>help(true);
  for(const d of document.querySelectorAll('dialog')){
    d.querySelector('[data-close]').onclick=()=>d.close();
    d.addEventListener('click',event=>{
      if(event.target!==d) return;
      const r=d.getBoundingClientRect();
      if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)d.close();
    });
  }


  function metric(id, value, min=2, max=2) {
    const field=$(id);
    const s = value==null ? '—' : fmt(value,min,max);
    field.textContent=s;
    field.title=s;
    field.parentElement.classList.toggle('long',s.length>7);
  }
  function update() {
    const values=Object.fromEntries(fieldIds.map(id=>[id,$(id).value]));
    values.includeBase=$('includeBase').checked;
    const parsed=core.parse(values);
    const invalid=Object.keys(parsed.errors).filter(id=>attempted||$(id).value.trim()!=='');
    const first=invalid[0];
    for(const id of fieldIds) $(id).setAttribute('aria-invalid',String(invalid.includes(id)));
    $('errors').hidden=!first;
    $('errors').textContent=first?t(parsed.errors[first],t(first),fmt(core.MAX_ROWS)):'';
    const loss=Number(values.loss.trim().replace(',','.'));
    if(Number.isFinite(loss)) $('lossRange').value=String(clamp(loss,0,99.9));
    $('lossRange').style.setProperty('--value',`${Number($('lossRange').value)/99.9*100}%`);
    model=parsed.model || null;
    const end=model?core.at(model,model.limit):null;
    metric('baseVal',model?.base,0,2);
    $('hpVal').parentElement.previousElementSibling.textContent =
      t(model && model.base > model.limit ? 'targetHp' : 'horse');
    metric('hpVal',model?.hp);
    metric('torqueVal',end?.torque);
    $('advice').hidden=!(model && model.base>model.limit);
    $('advice').textContent=$('advice').hidden?'':t('never',fmt(end.power,2),fmt(end.power*core.HP_PER_KW,2));
    data=model && live ? core.rows(model) : [];
    draw();
    view();
    return first;
  }
  form.addEventListener('input',e=>{
    if(e.target===$('lossRange')) $('loss').value=fmt(Number(e.target.value),0,1);
    page=1;
    $('toast').hidden=true;
    update();
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    attempted=true;
    page=1;
    live=true;
    const first=update();
    if(first) {
      live=false;
      $(first).focus();
      return;
    }
    toast(t('ready',fmt(data.length)));
    const bounds=$('output').getBoundingClientRect();
    if(bounds.top>innerHeight-232 || bounds.top<0) {
      $('output').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
  });
  form.addEventListener('reset',()=>{
    queueMicrotask(()=>{
      page=1;
      probeSpeed=0;
      live=attempted=codeView=false;
      showT=showP=true;
      $('toast').hidden=true;
      update();
      updateLines();
      $('torque').focus({preventScroll:true});
    });
  });
  $('motor').innerHTML=motorDrawing();
  const preference=getSetting('language');
  $('lang').value=languages.includes(preference)?preference:'auto';
  document.documentElement.dataset.theme=getSetting('theme')==='light'?'light':'dark';
  applyLanguage();
})();
