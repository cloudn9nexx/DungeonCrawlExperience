// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The crawler interface's look: industrial science-fantasy framing around a
 * gritty dungeon, and the System's broadcast styling for its announcements.
 * Palette (owner's art direction): background #101318, panels #242B34, text
 * #D9DEE5, System information #42D9CF, rewards #F5B942, danger #D74747, mana
 * blue, friendly green. Angular chamfers, thin rules, no rounded cards.
 */
export const STYLE = `
.wt{--bg:#101318;--panel:#242B34;--panel2:#1B2129;--panel3:#2C3540;--line:#394552;--line2:#4B5866;--text:#D9DEE5;
  --dim:#8D97A5;--sys:#42D9CF;--gold:#F5B942;--red:#D74747;--mana:#4F7FE8;--green:#5DBB6A;--warn:#E08A3C;
  --head:'Barlow Condensed','Arial Narrow','Roboto Condensed',sans-serif;
  --body:'IBM Plex Sans Variable','IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  --mono:'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace;
  --cut:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px);
  --cut-s:polygon(5px 0,100% 0,100% calc(100% - 5px),calc(100% - 5px) 100%,0 100%,0 5px);
  position:absolute;inset:0;pointer-events:none;color:var(--text);font:13px/1.35 var(--body);
  -webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.wt *{box-sizing:border-box}
.wt [hidden]{display:none!important}
.wt button{font:inherit;color:inherit}
.wt-chrome{position:absolute;pointer-events:auto;background:var(--bg)}
.wt-num{font-family:var(--mono);font-variant-numeric:tabular-nums}
.wt-h{font-family:var(--head);font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.wt-label{font-family:var(--head);font-weight:600;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.wt-sec{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-family:var(--head);font-weight:700;font-size:13px;
  letter-spacing:.14em;text-transform:uppercase;color:var(--sys)}
.wt-sec::after{content:'';flex:1;height:1px;background:linear-gradient(90deg,rgba(66,217,207,.45),rgba(66,217,207,0))}
.wt-sec small{font-family:var(--mono);font-size:11px;letter-spacing:0;color:var(--dim);text-transform:none}
.wt-note{color:var(--dim);font-size:12px;margin:4px 0}
.wt-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:4px 12px;border:1px solid var(--line2);
  background:var(--panel3);clip-path:var(--cut-s);cursor:pointer;font-family:var(--head)!important;font-weight:600;font-size:14px;
  letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}
.wt-btn:hover{background:#36414e}
.wt-btn:active{transform:translateY(1px)}
.wt-btn:disabled{opacity:.4;cursor:default}
.wt-btn[data-primary=true]{background:var(--sys);border-color:var(--sys);color:#06201E}
.wt-btn[data-danger=true]{border-color:rgba(215,71,71,.7);color:#F2A3A3}
.wt-btn[data-primary=true][data-danger=true]{background:var(--red);border-color:var(--red);color:#fff}
.wt-btn[data-gold=true]{background:var(--gold);border-color:var(--gold);color:#2A1C02}
.wt-btn[aria-pressed=true]{border-color:var(--sys);color:var(--sys);background:rgba(66,217,207,.12)}
.wt-icon-btn{display:grid;place-items:center;min-width:40px;height:40px;border:1px solid var(--line);background:var(--panel2);
  cursor:pointer;clip-path:var(--cut-s)}
.wt-icon-btn:hover{border-color:var(--sys);color:var(--sys)}
.wt-bar{position:relative;height:10px;background:#0B0E12;border:1px solid var(--line);overflow:hidden}
.wt-bar>i{position:absolute;inset:0 auto 0 0;width:calc(var(--v,1)*100%);background:var(--c,var(--red));transition:width .25s}
.wt-bar>b{position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 9px,rgba(0,0,0,.35) 9px 10px)}
.wt-bar[data-kind=hp]{--c:linear-gradient(90deg,#9E2E2E,var(--red))}
.wt-bar[data-kind=mp]{--c:linear-gradient(90deg,#2C4FA8,var(--mana))}
.wt-bar[data-kind=xp]{--c:linear-gradient(90deg,#1E8A83,var(--sys));height:6px}
.wt-bar[data-low=true]>i{animation:wt-pulse 1s ease-in-out infinite}
@keyframes wt-pulse{50%{filter:brightness(1.6)}}
.wt-sprite{image-rendering:pixelated;width:32px;height:32px}

/* ---------------- desktop frame ---------------- */
.wt-top{left:0;right:0;top:0;height:48px;display:flex;align-items:stretch;border-bottom:1px solid var(--line);
  background:linear-gradient(#171C23,#101318)}
.wt-brand{display:flex;align-items:center;gap:8px;padding:0 14px 0 12px;border-right:1px solid var(--line);
  font-family:var(--head);font-weight:700;font-size:17px;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap}
.wt-brand i{width:10px;height:10px;background:var(--sys);clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%);box-shadow:0 0 8px var(--sys)}
.wt-stat{display:flex;flex:0 0 auto;flex-direction:column;justify-content:center;gap:2px;padding:0 14px;border-right:1px solid var(--line);min-width:0}
.wt-stat .wt-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wt-stat b{font-family:var(--head);font-weight:600;font-size:18px;letter-spacing:.04em;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wt-stat--xp{min-width:190px}
.wt-stat--xp .wt-bar{width:100%}
.wt-stat--district{flex:1 1 150px;min-width:130px;max-width:340px}
.wt-tabs{display:flex;flex:0 1 auto;min-width:0;align-items:stretch;margin-left:auto}
@media (max-width:1600px){.wt-tab{padding:0 9px;font-size:13px;letter-spacing:.05em}.wt-tab kbd{display:none}
  .wt-brand{letter-spacing:.08em;font-size:15px}.wt-stat{padding:0 10px}.wt-stat--xp{min-width:150px}}
.wt-tab{display:flex;align-items:center;gap:6px;padding:0 12px;border:0;border-left:1px solid var(--line);background:transparent;cursor:pointer;
  font-family:var(--head)!important;font-weight:600;font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.wt-tab:hover{color:var(--text);background:#1C232B}
.wt-tab[aria-pressed=true]{color:var(--sys);box-shadow:inset 0 -2px 0 var(--sys);background:#17202A}
.wt-tab kbd{font-family:var(--mono);font-size:10px;padding:0 3px;border:1px solid var(--line2);color:var(--dim)}
.wt-tab .wt-badge{position:static}
.wt-badge{position:absolute;top:-6px;right:-6px;min-width:17px;height:17px;padding:0 4px;background:var(--gold);color:#2A1C02;
  font:700 10px/17px var(--mono);text-align:center;clip-path:var(--cut-s)}

.wt-side{top:48px;display:flex;flex-direction:column;gap:10px;padding:10px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;
  scrollbar-color:var(--line2) transparent}
.wt-left{left:0;border-right:1px solid var(--line)}
.wt-right{right:0;border-left:1px solid var(--line)}
.wt-card{position:relative;padding:10px;background:var(--panel);clip-path:var(--cut)}
.wt-card::before{content:'';position:absolute;left:0;top:8px;bottom:8px;width:2px;background:var(--sys);opacity:.55}
.wt-ident{display:flex;gap:10px;align-items:center}
.wt-portrait{position:relative;flex:none;width:76px;height:76px;display:grid;place-items:center;background:
  radial-gradient(circle at 50% 60%,#2C3A44,#12171D 70%);border:1px solid var(--line2);clip-path:var(--cut)}
.wt-portrait img{width:64px;height:64px;image-rendering:pixelated}
.wt-portrait::after{content:'';position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(66,217,207,.05) 0 1px,transparent 1px 3px);pointer-events:none}
.wt-name{font-family:var(--head);font-weight:700;font-size:20px;letter-spacing:.04em;line-height:1.05}
.wt-sub{color:var(--dim);font-size:12px}
.wt-vital{display:grid;grid-template-columns:32px 1fr auto;align-items:center;gap:8px;margin-top:8px}
.wt-vital .wt-num{font-size:13px}
.wt-attrs{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}
.wt-attr{display:flex;flex-direction:column;align-items:center;padding:6px 0 5px;background:var(--panel2);border:1px solid var(--line)}
.wt-attr b{font:600 18px/1 var(--mono)}
.wt-attr span{font-family:var(--head);font-weight:600;font-size:11px;letter-spacing:.1em;color:var(--dim)}
.wt-points{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding:6px 8px;
  border:1px solid rgba(245,185,66,.55);background:rgba(245,185,66,.08);color:var(--gold);font-size:12px}
.wt-points b{font:700 15px var(--mono)}
.wt-defs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:6px}
.wt-defs div{display:flex;justify-content:space-between;padding:3px 6px;background:var(--panel2);font-size:12px}
.wt-defs span{font-family:var(--head);letter-spacing:.08em;color:var(--dim)}
.wt-statuses{display:flex;flex-wrap:wrap;gap:4px}
.wt-status{padding:2px 7px;border:1px solid var(--line2);background:var(--panel2);font:600 12px var(--head);letter-spacing:.06em;
  text-transform:uppercase;cursor:help}
.wt-status[data-bad=true]{border-color:rgba(215,71,71,.7);color:#F1A1A1}
.wt-empty{color:var(--dim);font-size:12px;font-style:italic}

.wt-dmap{position:relative;width:100%;aspect-ratio:1/0.82;background:
  linear-gradient(rgba(66,217,207,.05) 1px,transparent 1px) 0 0/20px 20px,
  linear-gradient(90deg,rgba(66,217,207,.05) 1px,transparent 1px) 0 0/20px 20px,#0E1217;border:1px solid var(--line)}
.wt-dmap svg{position:absolute;inset:0;width:100%;height:100%}
.wt-dmap text{font-family:var(--head);font-weight:600;letter-spacing:.04em}
.wt-legend{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:6px;font-size:11px;color:var(--dim)}
.wt-legend i{display:inline-block;width:10px;height:10px;margin-right:4px;vertical-align:-1px}
.wt-obj{display:flex;gap:8px;padding:6px 0;border-bottom:1px solid rgba(57,69,82,.6);font-size:12.5px}
.wt-obj:last-child{border-bottom:0}
.wt-obj i{flex:none;width:9px;height:9px;margin-top:4px;background:var(--sys);clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
.wt-obj[data-done=true]{color:var(--dim)}
.wt-obj[data-done=true] i{background:var(--green)}
.wt-obj[data-tone=gold] i{background:var(--gold)}
.wt-obj[data-tone=red] i{background:var(--red)}
.wt-comp{display:flex;gap:8px;align-items:center;padding:6px 0}
.wt-comp img{width:36px;height:36px;image-rendering:pixelated;background:var(--panel2);border:1px solid var(--line)}
.wt-mini{width:100%;image-rendering:pixelated;background:#06080A;border:1px solid var(--line)}

.wt-viewframe{position:absolute;pointer-events:none;border:1px solid var(--line)}
.wt-viewframe::before,.wt-viewframe::after{content:'';position:absolute;width:18px;height:18px;border:2px solid var(--sys);opacity:.7}
.wt-viewframe::before{left:-1px;top:-1px;border-right:0;border-bottom:0}
.wt-viewframe::after{right:-1px;bottom:-1px;border-left:0;border-top:0}
.wt-placebadge{position:absolute;pointer-events:none;padding:2px 10px;background:rgba(16,19,24,.82);border-left:2px solid var(--sys);
  font:600 13px var(--head);letter-spacing:.12em;text-transform:uppercase;color:var(--text)}
.wt-placebadge small{color:var(--sys);margin-right:6px}

.wt-bottom{left:0;right:0;bottom:0;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:minmax(0,1fr);gap:0;border-top:1px solid var(--line);
  background:linear-gradient(#141920,#101318)}
.wt-feed{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;border-right:1px solid var(--line)}
.wt-feed__head{display:flex;align-items:center;gap:8px;padding:4px 10px;border-bottom:1px solid var(--line)}
.wt-feed__list{flex:1;min-height:0;overflow-y:auto;padding:4px 10px 6px;font-size:13px;line-height:1.4;scrollbar-width:thin;scrollbar-color:var(--line2) transparent;user-select:text;-webkit-user-select:text}
.wt-feed__item{padding:1px 0}
.wt-feed__item[data-ch=sys]{color:var(--sys)}
.wt-feed__item[data-ch=talk]{color:#C9D4E0;font-style:italic}
.wt-feed__item[data-ch=danger]{color:#F08A8A}
.wt-feed__item[data-ch=gain]{color:#9BE0A6}
.wt-feed__item[data-old=true]{opacity:.62}
.wt-feed__turn{font:11px var(--mono);color:#5F6B79;margin-right:6px}
.wt-prompt{display:flex;align-items:center;gap:8px;padding:4px 10px;background:rgba(66,217,207,.1);border-top:1px solid rgba(66,217,207,.4);
  color:var(--sys);font-weight:600}
.wt-feed[data-expanded=true]{position:fixed;left:0;right:0;bottom:0;height:min(62vh,560px);z-index:20;background:var(--bg);border-top:1px solid var(--sys)}
.wt-dock{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:8px 12px}
.wt-actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-start}
.wt-actions .wt-btn{min-height:34px;font-size:13px}
.wt-slots{display:flex;gap:6px}
.wt-slot{position:relative;flex:none;width:54px;height:54px;padding:0;border:1px solid var(--line2);background:
  radial-gradient(circle at 50% 40%,#28313B,#161B21);cursor:pointer;clip-path:var(--cut-s)}
.wt-slot:hover{border-color:var(--sys)}
.wt-slot img{width:40px;height:40px;margin:6px;image-rendering:pixelated}
.wt-slot[data-off=true] img{opacity:.38;filter:grayscale(.6)}
.wt-slot[data-empty=true]{background:repeating-linear-gradient(45deg,#151A20 0 6px,#12161B 6px 12px)}
.wt-slot__key{position:absolute;left:3px;top:1px;font:600 10px var(--mono);color:var(--dim)}
.wt-slot__qty{position:absolute;right:3px;bottom:1px;font:700 11px var(--mono);text-shadow:0 1px 2px #000}
.wt-slot__tag{position:absolute;left:3px;bottom:1px;font:700 10px var(--mono);color:var(--sys);text-shadow:0 1px 2px #000}
.wt-slot__name{display:grid;place-items:center;height:100%;padding:3px;font:600 10px/1.05 var(--head);letter-spacing:.04em;text-transform:uppercase;text-align:center;overflow:hidden}
.wt-slot__pin{position:absolute;right:2px;top:2px;width:6px;height:6px;background:var(--sys)}

/* ---------------- panels (dedicated, no game time) ---------------- */
.wt-panel{position:absolute;display:flex;flex-direction:column;pointer-events:auto;background:rgba(16,19,24,.985);border:1px solid var(--line2);
  box-shadow:0 0 0 1px #000,0 24px 60px rgba(0,0,0,.6);z-index:6}
.wt-panel__head{flex:none;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;border-bottom:1px solid var(--line);
  background:linear-gradient(90deg,rgba(66,217,207,.12),rgba(66,217,207,0) 60%)}
.wt-panel__title{margin:0;font:700 22px/1 var(--head);letter-spacing:.1em;text-transform:uppercase}
.wt-panel__sub{color:var(--dim);font:12px var(--mono)}
.wt-panel__tabs{display:flex;gap:4px;margin-left:auto;overflow-x:auto;scrollbar-width:none}
.wt-panel__body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px 14px 18px;scrollbar-width:thin;scrollbar-color:var(--line2) transparent}
.wt-panel__foot{flex:none;padding:6px 14px;border-top:1px solid var(--line);color:var(--dim);font-size:11px}
.wt-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;align-items:start}
.wt-list{display:flex;flex-direction:column;gap:3px;margin:0;padding:0;list-style:none}
.wt-row{display:flex;align-items:center;gap:10px;width:100%;min-height:46px;padding:5px 8px;border:1px solid transparent;
  border-left:3px solid var(--tone,var(--line));background:var(--panel2);text-align:left;cursor:pointer}
.wt-row:hover{background:#222932}
.wt-row[aria-selected=true]{border-color:var(--sys);border-left-color:var(--sys);background:#1C2A31}
.wt-row[data-off=true]{opacity:.55}
.wt-row img{flex:none;width:36px;height:36px;image-rendering:pixelated}
.wt-row__main{flex:1;min-width:0}
.wt-row__name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wt-row__meta{display:block;color:var(--dim);font-size:12px}
.wt-letter{flex:none;width:16px;color:var(--dim);font:12px var(--mono);text-align:center}
.wt-qty{flex:none;font:600 12px var(--mono);color:var(--text)}
.wt-tag{flex:none;padding:1px 6px;border:1px solid currentColor;font:600 11px var(--head);letter-spacing:.08em;text-transform:uppercase}
.wt-r-common{--tone:#7E8894;color:#AEB6C0}
.wt-r-uncommon{--tone:#5DBB6A;color:#8FD69A}
.wt-r-rare{--tone:#4F7FE8;color:#8EADF5}
.wt-r-artefact{--tone:#B07CF0;color:#CDA8F7}
.wt-r-unique{--tone:#F5B942;color:#F5B942}
.wt-r-unknown{--tone:#4B5866;color:#8D97A5}
.wt-chips{display:flex;gap:4px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}
.wt-chip{flex:none;min-height:32px;padding:2px 12px;border:1px solid var(--line2);background:var(--panel2);cursor:pointer;
  font:600 13px var(--head)!important;letter-spacing:.08em;text-transform:uppercase}
.wt-chip[aria-pressed=true]{border-color:var(--sys);color:var(--sys);background:rgba(66,217,207,.1)}
.wt-equip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:12px}
.wt-eslot{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:76px;padding:6px 4px;
  border:1px solid var(--line);border-bottom:2px solid var(--tone,var(--line));background:var(--panel2);cursor:pointer;text-align:center}
.wt-eslot img{width:36px;height:36px;image-rendering:pixelated}
.wt-eslot span{font:600 10px var(--head);letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
.wt-eslot em{font-style:normal;font-size:11px;line-height:1.15;max-height:2.3em;overflow:hidden}
.wt-eslot[data-empty=true]{opacity:.55;cursor:default}
.wt-inspect{margin-top:12px;padding:12px;border:1px solid var(--line2);border-top:2px solid var(--tone,var(--sys));background:var(--panel);
  clip-path:var(--cut)}
.wt-inspect__head{display:flex;align-items:center;gap:12px;margin-bottom:8px}
.wt-inspect__head img{width:56px;height:56px;image-rendering:pixelated;background:#0E1217;border:1px solid var(--line)}
.wt-inspect__name{font:700 19px/1.1 var(--head);letter-spacing:.04em}
.wt-desc{white-space:pre-wrap;color:#C3CAD3;font-size:13px;line-height:1.45;max-height:260px;overflow-y:auto;margin:8px 0;padding-right:4px;user-select:text;-webkit-user-select:text}
.wt-stats{display:grid;grid-template-columns:auto 1fr auto;gap:2px 10px;margin:8px 0;font-size:12.5px}
.wt-stats span{color:var(--dim)}
.wt-up{color:var(--green)}
.wt-down{color:var(--red)}
.wt-restrict{color:#F1A1A1;font-size:12px;margin:2px 0}
.wt-actions-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.wt-kv{display:grid;grid-template-columns:minmax(110px,auto) 1fr;gap:4px 12px;font-size:13px}
.wt-kv dt{color:var(--dim);font-family:var(--head);letter-spacing:.08em;text-transform:uppercase;font-size:12px;padding-top:1px}
.wt-kv dd{margin:0}
.wt-grid-stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px}
.wt-gs{padding:7px 9px;background:var(--panel2);border:1px solid var(--line)}
.wt-gs b{display:block;font:600 19px var(--mono)}
.wt-gs span{font:600 11px var(--head);letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
.wt-progress{display:block;height:4px;margin-top:4px;background:#0B0E12;overflow:hidden}
.wt-progress>i{display:block;height:100%;width:calc(var(--v,0)*100%);background:var(--sys)}
.wt-train{flex:none;min-width:70px;min-height:36px;border:1px solid var(--line2);background:var(--panel3);color:var(--dim);cursor:pointer;
  font:600 13px var(--head)!important;letter-spacing:.08em;text-transform:uppercase}
.wt-train[data-train="1"]{border-color:var(--green);color:#9BE0A6}
.wt-train[data-train="2"]{border-color:var(--gold);background:var(--gold);color:#2A1C02}
.wt-train:disabled{opacity:.4}
.wt-seg{display:inline-flex;border:1px solid var(--line2)}
.wt-seg button{min-height:34px;padding:2px 12px;border:0;background:transparent;color:var(--dim);cursor:pointer;font:600 13px var(--head)!important;letter-spacing:.08em;text-transform:uppercase}
.wt-seg button[aria-pressed=true]{background:var(--sys);color:#06201E}
.wt-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px}
.wt-stepper{display:flex;align-items:center;gap:6px;margin:4px 0 6px 46px}
.wt-stepper output{min-width:52px;text-align:center;font:700 14px var(--mono)}
.wt-ach{padding:8px 10px;margin-bottom:6px;border-left:3px solid var(--gold);background:linear-gradient(90deg,rgba(245,185,66,.1),rgba(245,185,66,0) 70%)}
.wt-ach b{display:block;color:var(--gold);font:700 16px var(--head);letter-spacing:.06em;text-transform:uppercase}
.wt-comm{padding:6px 10px;margin-bottom:4px;border-left:2px solid var(--line2);background:var(--panel2);font-size:13px}
.wt-comm[data-ch=sys]{border-left-color:var(--sys)}
.wt-comm small{display:block;font:11px var(--mono);color:#5F6B79}
.wt-disp{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border:1px solid currentColor;font:700 12px var(--head);letter-spacing:.12em;text-transform:uppercase}
.wt-disp i{width:9px;height:9px;background:currentColor}
.wt-disp[data-d=hostile]{color:var(--red)}
.wt-disp[data-d=hostile] i{clip-path:polygon(50% 0,100% 100%,0 100%)}
.wt-disp[data-d=wary]{color:var(--warn)}
.wt-disp[data-d=wary] i{clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
.wt-disp[data-d=neutral]{color:#AEB6C0}
.wt-disp[data-d=neutral] i{border-radius:50%}
.wt-disp[data-d=surrendered]{color:var(--sys)}
.wt-disp[data-d=surrendered] i{clip-path:polygon(0 40%,100% 40%,100% 60%,0 60%)}
.wt-disp[data-d=friendly]{color:var(--green)}
.wt-disp[data-d=friendly] i{background:transparent;border:2px solid currentColor;border-radius:50%}
.wt-disp[data-d=allied]{color:#5FD3A0}
.wt-disp[data-d=allied] i{clip-path:polygon(50% 0,100% 20%,100% 60%,50% 100%,0 60%,0 20%)}
.wt-healthbar{display:flex;gap:2px;margin:4px 0}
.wt-healthbar i{flex:1;height:7px;background:#0B0E12;border:1px solid var(--line)}
.wt-healthbar i[data-on=true]{background:var(--hc,var(--green));border-color:transparent}
.wt-attrs-list{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}
.wt-attrs-list span{padding:1px 7px;background:var(--panel3);font-size:12px}

/* ---------------- System announcements ---------------- */
.wt-banners{position:absolute;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;z-index:8}
.wt-banner{position:relative;display:flex;align-items:center;gap:10px;max-width:min(560px,92%);padding:8px 14px 8px 12px;pointer-events:auto;
  background:linear-gradient(90deg,rgba(14,30,34,.96),rgba(16,19,24,.94));border:1px solid rgba(66,217,207,.6);
  box-shadow:0 0 18px rgba(66,217,207,.18),0 10px 30px rgba(0,0,0,.5);clip-path:var(--cut);animation:wt-banner-in .35s ease-out both}
.wt-banner[data-tone=gold]{border-color:rgba(245,185,66,.7);background:linear-gradient(90deg,rgba(40,30,10,.96),rgba(16,19,24,.94));box-shadow:0 0 18px rgba(245,185,66,.18)}
.wt-banner[data-tone=red]{border-color:rgba(215,71,71,.75);background:linear-gradient(90deg,rgba(44,14,16,.96),rgba(16,19,24,.94))}
.wt-banner__tag{flex:none;padding:1px 6px;background:var(--sys);color:#06201E;font:700 11px var(--head);letter-spacing:.16em}
.wt-banner[data-tone=gold] .wt-banner__tag{background:var(--gold);color:#2A1C02}
.wt-banner[data-tone=red] .wt-banner__tag{background:var(--red);color:#fff}
.wt-banner__text{font-size:13.5px;line-height:1.3}
.wt-banner[data-out=true]{animation:wt-banner-out .4s ease-in both}
@keyframes wt-banner-in{from{opacity:0;transform:translateY(-14px) scaleX(.94)}to{opacity:1;transform:none}}
@keyframes wt-banner-out{to{opacity:0;transform:translateY(-10px)}}

.wt-cast{position:absolute;inset:0;display:grid;place-items:center;pointer-events:auto;z-index:12;
  background:radial-gradient(ellipse at center,rgba(8,12,16,.55),rgba(4,6,8,.9));animation:wt-fade .3s ease-out both}
.wt-cast__frame{position:relative;width:min(640px,94%);padding:0;background:#0C1014;border:1px solid var(--tone,var(--gold));
  box-shadow:0 0 0 1px #000,0 0 50px color-mix(in srgb,var(--tone,var(--gold)) 30%,transparent);clip-path:var(--cut);overflow:hidden;
  animation:wt-cast-in .5s cubic-bezier(.2,.9,.25,1.15) both}
.wt-cast__bar{display:flex;align-items:center;gap:8px;padding:6px 12px;background:#06080A;border-bottom:1px solid var(--line);
  font:700 12px var(--head);letter-spacing:.2em;text-transform:uppercase;color:var(--dim)}
.wt-live{display:inline-flex;align-items:center;gap:5px;padding:0 6px;background:var(--red);color:#fff}
.wt-live::before{content:'';width:6px;height:6px;border-radius:50%;background:#fff;animation:wt-blink 1s steps(2) infinite}
@keyframes wt-blink{50%{opacity:0}}
.wt-cast__body{position:relative;display:flex;gap:18px;align-items:center;padding:22px 22px 18px}
.wt-cast__body::before{content:'';position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 1px,transparent 1px 3px);pointer-events:none}
.wt-cast__art{flex:none;width:112px;height:112px;display:grid;place-items:center;background:radial-gradient(circle,color-mix(in srgb,var(--tone,var(--gold)) 25%,#0C1014),#0C1014 70%);
  border:1px solid var(--line2);clip-path:var(--cut)}
.wt-cast__art img{width:96px;height:96px;image-rendering:pixelated}
.wt-cast__kicker{font:700 13px var(--head);letter-spacing:.3em;text-transform:uppercase;color:var(--tone,var(--gold))}
.wt-cast__title{margin:4px 0 6px;font:700 34px/1 var(--head);letter-spacing:.04em;text-transform:uppercase}
.wt-cast__text{color:#C3CAD3;font-size:14px}
.wt-cast__quip{margin-top:10px;padding-left:10px;border-left:2px solid var(--sys);color:var(--sys);font-size:13px;font-style:italic}
.wt-cast__foot{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--line);background:#06080A}
.wt-cast__ticker{overflow:hidden;white-space:nowrap;color:var(--dim);font:12px var(--mono)}
@keyframes wt-fade{from{opacity:0}}
@keyframes wt-cast-in{from{opacity:0;transform:scale(.86) skewX(-4deg)}to{opacity:1;transform:none}}

.wt-boxui .wt-cast__frame{width:min(720px,96%)}
.wt-box-grade{display:inline-block;padding:2px 10px;font:700 13px var(--head);letter-spacing:.2em;text-transform:uppercase;color:#0C1014;background:var(--tone)}
.wt-box-items{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;padding:0 22px 16px;max-height:46vh;overflow-y:auto}
.wt-box-item{position:relative;display:flex;align-items:center;gap:8px;padding:8px;background:var(--panel2);border:1px solid var(--line);
  border-left:3px solid var(--tone,var(--line2));font-size:12.5px;line-height:1.25;animation:wt-reveal .45s ease-out both}
.wt-box-item img{width:36px;height:36px;image-rendering:pixelated}
.wt-box-item[data-got=false]{border-color:rgba(215,71,71,.8);background:rgba(215,71,71,.08)}
.wt-box-item[data-got=false]::after{content:'NO ROOM · WAITING IN BOX';position:absolute;right:4px;bottom:-1px;font:700 9px var(--head);letter-spacing:.1em;color:var(--red)}
.wt-box-item[data-hidden=true]{visibility:hidden;animation:none}
.wt-box-glyph{display:grid;place-items:center;width:36px;height:36px;background:var(--panel3);color:var(--gold);font:700 16px var(--mono)}
@keyframes wt-reveal{from{opacity:0;transform:translateY(10px) scale(.9)}to{opacity:1;transform:none}}
.wt-shake{animation:wt-shake .5s ease-in-out infinite}
@keyframes wt-shake{25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}

/* ---------------- effects over the dungeon ---------------- */
.wt-fx{position:absolute;overflow:hidden;pointer-events:none;z-index:4}
.wt-fx__num{position:absolute;transform:translate(-50%,-50%);font:800 16px var(--mono);color:#fff;
  text-shadow:0 0 3px #000,0 1px 0 #000,0 0 8px rgba(215,71,71,.9);animation:wt-float 1.1s ease-out both;white-space:nowrap}
.wt-fx__num[data-kind=heal]{color:#B8F5C2;text-shadow:0 0 3px #000,0 0 8px rgba(93,187,106,.9)}
.wt-fx__num[data-kind=you]{color:#FF8F8F;font-size:18px}
.wt-fx__num[data-kind=ally]{color:#FFB3B3}
.wt-fx__warns{position:absolute;inset:0}
.wt-fx__warn{position:absolute;box-sizing:border-box;border:2px dashed var(--red);
  background:repeating-linear-gradient(45deg,rgba(215,71,71,.28) 0 4px,transparent 4px 9px);animation:wt-warn 1s ease-in-out infinite alternate}
@keyframes wt-warn{from{opacity:.55}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.wt-fx__warn{animation:none}}
.wt-fx__hit{position:absolute;transform:translate(-50%,-50%) rotate(var(--a,0deg));width:var(--s,32px);height:4px;
  background:linear-gradient(90deg,transparent,#fff,var(--red),transparent);box-shadow:0 0 8px var(--red);animation:wt-slash .3s ease-out both}
.wt-fx__burst{position:absolute;transform:translate(-50%,-50%);width:var(--s,32px);height:var(--s,32px);border:2px solid var(--c,var(--red));
  clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);animation:wt-burst .6s ease-out both}
.wt-fx__ring{position:absolute;transform:translate(-50%,-50%);width:var(--s,32px);height:var(--s,32px);border:2px solid var(--c,var(--gold));animation:wt-ring .9s ease-out both}
.wt-fx__label{position:absolute;transform:translate(-50%,-140%);padding:0 5px;background:rgba(16,19,24,.85);border:1px solid var(--c,var(--gold));
  color:var(--c,var(--gold));font:700 11px var(--head);letter-spacing:.14em;text-transform:uppercase;animation:wt-float 1.6s ease-out both;white-space:nowrap}
.wt-fx__vignette{position:absolute;inset:0;animation:wt-vig .6s ease-out both;background:radial-gradient(ellipse at var(--vx,50%) var(--vy,50%),transparent 55%,rgba(215,71,71,.45))}
@keyframes wt-float{from{opacity:0;transform:translate(-50%,-30%)}15%{opacity:1}to{opacity:0;transform:translate(-50%,-160%)}}
@keyframes wt-slash{from{opacity:0;transform:translate(-50%,-50%) rotate(var(--a,0deg)) scaleX(.2)}30%{opacity:1}to{opacity:0;transform:translate(-50%,-50%) rotate(var(--a,0deg)) scaleX(1.3)}}
@keyframes wt-burst{from{opacity:1;transform:translate(-50%,-50%) scale(.4) rotate(0)}to{opacity:0;transform:translate(-50%,-50%) scale(1.6) rotate(40deg)}}
@keyframes wt-ring{from{opacity:1;transform:translate(-50%,-50%) scale(.5)}to{opacity:0;transform:translate(-50%,-50%) scale(2)}}
@keyframes wt-vig{from{opacity:1}to{opacity:0}}

.wt-aim{position:absolute;display:flex;align-items:center;gap:8px;padding:7px 12px;background:rgba(10,24,26,.92);border:1px solid var(--sys);
  color:var(--text);font-size:13px;pointer-events:none;z-index:5;clip-path:var(--cut-s)}
.wt-aim b{color:var(--sys);font-family:var(--head);letter-spacing:.08em;text-transform:uppercase}

.wt-picker{position:absolute;inset:0;display:grid;place-items:end center;pointer-events:auto;z-index:14;background:rgba(4,6,8,.6)}
.wt-picker__sheet{width:min(560px,100%);max-height:70%;display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--line2);border-bottom:0}
.wt-picker__sheet .wt-panel__body{padding:10px}

/* ---------------- phones ---------------- */
.wt-hud{left:0;right:0;top:0;display:flex;align-items:center;gap:8px;padding:6px 8px;padding-top:max(6px,env(safe-area-inset-top));
  border-bottom:1px solid var(--line);background:linear-gradient(#171C23,#101318)}
.wt-hud__face{position:relative;flex:none;width:44px;height:44px;display:grid;place-items:center;padding:0;border:1px solid var(--line2);
  background:radial-gradient(circle at 50% 60%,#2C3A44,#12171D 70%);clip-path:var(--cut-s);cursor:pointer}
.wt-hud__face img{width:40px;height:40px;image-rendering:pixelated}
.wt-hud__face .wt-badge{top:0;right:0}
.wt-hud__vitals{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.wt-hud__line{display:flex;align-items:center;gap:6px;min-width:0}
.wt-hud__line .wt-bar{flex:1;height:9px}
.wt-hud__line .wt-num{flex:none;min-width:48px;font-size:12px;text-align:right}
.wt-hud__meta{display:flex;align-items:center;gap:6px;min-width:0;font:600 12px var(--head);letter-spacing:.08em;text-transform:uppercase;color:var(--dim);white-space:nowrap;overflow:hidden}
.wt-hud__meta b{color:var(--text)}
.wt-hud__meta em{font-style:normal;color:#F1A1A1}
.wt-hud__btn{flex:none;width:44px;height:44px}
.wt-ticker{position:absolute;left:0;right:0;display:flex;flex-direction:column;gap:1px;padding:4px 8px;pointer-events:auto;
  background:linear-gradient(rgba(16,19,24,.88),rgba(16,19,24,.55));font-size:12.5px;line-height:1.3;z-index:3}
.wt-ticker[data-empty=true]{display:none}
.wt-ticker__item{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wt-ticker__item[data-fresh=false]{opacity:.65}
.wt-mbottom{left:0;right:0;bottom:0;display:flex;flex-direction:column;border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom);
  background:linear-gradient(#141920,#101318)}
.wt-mactions{display:flex;gap:5px;padding:6px 6px 0;overflow-x:auto;scrollbar-width:none}
.wt-mactions .wt-btn{flex:1 0 auto;min-height:44px;min-width:60px;padding:2px 8px;font-size:13px}
.wt-mactions .wt-btn[data-wide=true]{flex:3 0 auto}
.wt-mslots{display:grid;grid-template-columns:repeat(6,1fr);gap:5px;padding:6px}
.wt-mslots .wt-slot{width:100%;height:48px}
.wt-mslots .wt-slot img{width:36px;height:36px;margin:5px auto;display:block}
.wt-nav{display:grid;grid-template-columns:repeat(5,1fr);border-top:1px solid var(--line)}
.wt-nav button{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:50px;border:0;
  background:transparent;color:var(--dim);cursor:pointer;font:600 12px var(--head)!important;letter-spacing:.1em;text-transform:uppercase}
.wt-nav button[aria-pressed=true]{color:var(--sys);box-shadow:inset 0 2px 0 var(--sys);background:#17202A}
.wt-nav .wt-badge{top:4px;right:calc(50% - 22px)}
.wt--mobile .wt-panel{left:0;right:0;border-left:0;border-right:0}
.wt--mobile .wt-panel__title{font-size:19px}
.wt--mobile .wt-panel__body{padding:10px 10px 16px}
.wt--mobile .wt-cols{grid-template-columns:1fr}
.wt--mobile .wt-equip{grid-template-columns:repeat(4,minmax(0,1fr))}
.wt--mobile .wt-row{min-height:48px}
.wt--mobile .wt-cast__body{flex-direction:column;text-align:center;padding:18px 14px 14px}
.wt--mobile .wt-cast__title{font-size:28px}
.wt--mobile .wt-cast__quip{border-left:0;padding-left:0}
.wt--mobile .wt-banner{max-width:94%}
.wt--mobile .wt-inspect{position:sticky;bottom:-16px;max-height:62vh;overflow-y:auto;box-shadow:0 -10px 24px rgba(0,0,0,.6)}
.wt--mobile .wt-desc{max-height:180px}

.wt[data-motion=reduced] *,.wt[data-motion=off] *{animation-duration:.001s!important;animation-iteration-count:1!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.wt *{animation-duration:.001s!important;animation-iteration-count:1!important;transition:none!important}}

/* ---------------- interface additions ---------------- */
.wt-stage{position:absolute;inset:0;pointer-events:none;z-index:12}
.wt-stage>.wt-cast{pointer-events:auto}
.wt-inspect-wrap{position:absolute;z-index:5;pointer-events:auto;overflow-y:auto;overscroll-behavior:contain}
.wt-creature{position:relative;padding:10px 12px;background:rgba(20,25,32,.97);border:1px solid var(--line2);border-top:2px solid var(--sys);
  clip-path:var(--cut);box-shadow:0 14px 40px rgba(0,0,0,.55)}
.wt-creature[data-d=hostile]{border-top-color:var(--red)}
.wt-creature[data-d=wary]{border-top-color:var(--warn)}
.wt-creature[data-d=friendly],.wt-creature[data-d=allied]{border-top-color:var(--green)}
.wt-creature .wt-inspect__head{margin-bottom:6px}
.wt-creature .wt-inspect__head img{width:64px;height:64px;image-rendering:pixelated;background:radial-gradient(circle,#26313B,#0E1217 70%);border:1px solid var(--line)}
.wt-creature .wt-kv{grid-template-columns:auto 1fr;font-size:12.5px}
.wt-details{margin-top:6px}
.wt-details summary{cursor:pointer;color:var(--sys);font:600 12px var(--head);letter-spacing:.12em;text-transform:uppercase;min-height:28px;display:flex;align-items:center}
.wt-more-dot{position:absolute;right:3px;top:3px;width:4px;height:4px;background:var(--dim)}
.wt-btn{position:relative}
.wt-bottom[data-slim=true]{grid-template-columns:1fr}
.wt-bottom[data-slim=true] .wt-dock{padding:8px}
.wt-ticker__item[data-ch=sys]{color:var(--sys)}
.wt-ticker__item[data-ch=danger]{color:#F08A8A}
.wt-ticker__item[data-ch=talk]{font-style:italic}
.wt-desktop,.wt-phone{position:absolute;inset:0;pointer-events:none}
.wt-desktop>*,.wt-phone>*{pointer-events:auto}
.wt-phone>.wt-ticker{pointer-events:auto}
.wt--side .wt-hud{right:auto;border-left:1px solid var(--line)}
.wt--side .wt-mbottom{border-left:1px solid var(--line);border-top:0;justify-content:flex-end}
.wt--side .wt-mactions{flex-wrap:wrap;overflow:visible}
.wt--side .wt-mslots{grid-template-columns:repeat(3,1fr)}
.wt--mobile .wt-btn{min-height:44px}
.wt--mobile .wt-chip{min-height:40px}
.wt--mobile .wt-icon-btn{min-width:44px;height:44px}
.wt--mobile .wt-tab{min-height:44px}
.wt--mobile .wt-creature .wt-inspect__head img{width:56px;height:56px}
.wt[data-ingame=false] .wt-mbottom{border-top:1px solid var(--sys)}
`;
