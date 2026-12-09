# แก้ / เพิ่ม / ลบ กฎ — คู่มือไฟล์ข้อมูล

กฎทั้งหมดของเกมอยู่ในไฟล์ JSON ข้างล่าง แก้แล้วรัน `npm test` เพื่อเช็ก แล้ว `npm run build` เพื่อ build ใหม่
ตอนนี้โฟกัส **Space Marines (SM)**, **Orks (ORK)**, **Adeptus Custodes (AC)**, **Thousand Sons (TS)** และ **Chaos Space Marines (CSM)** — faction อื่นใช้ได้แต่ระบบอ่านจากข้อความการ์ดเท่าที่อ่านได้

| อยากแก้อะไร | ไฟล์ |
|---|---|
| ค่าบนการ์ด (M/T/Sv/W, อาวุธ, แต้ม, keyword) | `data/overrides/<FACTION>.json` (ดู `data/overrides/README.md`) — อย่าแก้ `public/data/factions/*.json` ตรง ๆ เพราะถูกสร้างใหม่จาก Wahapedia |
| **แต้ม (Munitorum Field Manual)**: ราคา unit, ราคาตัวที่ 3/4 ขึ้นไป, ราคา enhancement, DP และ Force Disposition ของ detachment, ราคา wargear | `data/points/mfm-YYYY-MM.txt` (ไฟล์ใหม่ต่อการอัปเดตแต่ละครั้ง อ่านเรียงชื่อไฟล์ ไฟล์หลังทับไฟล์ก่อน) รูปแบบอยู่หัว "points updates" ใน `scripts/build-data.mjs` แล้วรัน `npm run data` (ดึง Wahapedia: `node scripts/build-data.mjs --fetch`) unit ที่ MFM ตั้งราคาจะถูกใส่ในเกมแม้มาจาก Forge World |
| **Errata ของ Munitorum Field Manual / FAQ** (ข้อความการ์ด, อาวุธ, keyword, stratagem, enhancement ที่ errata เปลี่ยน) | `data/errata/*.json` รูปแบบ `{FACTION_ID: patch}` แบบเดียวกับ `data/overrides` ใส่ทีหลังสุดตอน `npm run data` (หลัง points, leaders, final) อ่านเรียงชื่อไฟล์; ไฟล์ปัจจุบัน `mfm-2026-12.json` (Strategic Commander / Tactical Leader) และ `mfm-2026-12-units.json` (errata ราย unit/detachment ของ v1.7) กติกาที่ engine รันแก้ที่ `data/abilities`, `data/stratagems`, `data/detachment-rules.json` ตามเดิม |
| wargear เริ่มต้นของ unit ใหม่ (ตาม meta ทัวร์นาเมนต์) | `data/wargear-meta.json` สร้างด้วย `npm run data:meta` (ดึงลิสต์ GT จาก listhammer.info, แคชใน `node_modules/.cache/listhammer`); โค้ดคือ `metaWargear` ใน `src/engine/army.ts` ตัวเลือกที่เสีย point ไม่ใส่ให้ |
| **Space Marines (Codex 2026)** | `data/packs/SM.listforge-pack.json` (ไฟล์ ListForge) + `data/packs/SM.cards.txt` (การ์ด stratagem) — `npm run data` สร้าง SM จาก pack นี้แทน Wahapedia (ดู `scripts/pack.mjs`) |
| **Adeptus Custodes (Codex 2026)** | `data/packs/AC.listforge-pack.json` — Martial Ka'tah (readied) อยู่ใน `data/detachment-rules.json` key `Martial Ka'tah` |
| **Thousand Sons (Faction Pack v1.3)** | ค่าที่ pack เปลี่ยน (T, inferno S/AP, stratagem) อยู่ใน `data/overrides/TS.json`; Rituals (Cabal of Sorcerers) อยู่ใน `src/factions/rituals.ts` + bot ใน `src/ai/botRituals.ts`; Flow of Magic ใน `src/factions/flow.ts` |
| **Chaos Space Marines (Faction Pack v1.3)** | ค่าที่ pack เปลี่ยน (T5/T6, boltgun S5 AP-1 …) อยู่ใน `data/overrides/CSM.json`; Dark Pacts อยู่ใน `src/factions/darkPacts.ts` (mark `darkPact`, ผ่านเทสต์ได้ mark `pactOk:lethal` / `pactOk:sustained`); focus of hatred / Vendetta ใช้ช่องเดียวกับ Oath of Moment (`markRuleName` ใน `src/engine/game.ts`) |
| **Emperor's Children (Faction Pack v1.3)** | ค่าที่ pack เปลี่ยน (T5/T6, W3, bolt S5 AP-1, Frantic Focus, Vengeful Surge) อยู่ใน `data/overrides/EC.json`; Thrill Seekers (ข้อจำกัดเป้า), Pledges to the Dark Prince (Pact points), Favoured Champions, Sensational Performance, Daemonic Poisons อยู่ใน `src/factions/emperorsChildren.ts` |
| **Death Guard (Faction Pack v1.3)** | ค่าที่ pack เปลี่ยน (bolt/combi S5 AP-1, ตาราง Contagion Range) อยู่ใน `data/overrides/DG.json`; Nurgle's Gift (Contagion Range, Afflicted, Plagues), Worldblight, Miasmic Bombardment, Deadly Vectors, Numberless Horde, Blighted Land, Signal Pox อยู่ใน `src/factions/deathGuard.ts` |
| ขนาด/รูปทรงฐาน (วงรี, ตัวรถ) | ตาราง `HULLS` (ยาว × กว้าง นิ้ว) และ `ROUND` ใน `src/engine/army.ts` → `baseShape()` |
| **Imperial / Chaos Knights** | Code Chivalric (Deeds/Qualities), Harbingers of Dread, Bondsman, Super-heavy Walker และกฎ detachment ทุกอัน อยู่ใน `src/factions/knights.ts` + `data/detachment-rules.json`; ค่าที่ pack เปลี่ยนอยู่ใน `data/overrides/QI.json`, `data/overrides/QT.json` |
| Ability ของ datasheet | `data/abilities/SM.json`, `data/abilities/ORK.json`, `data/abilities/AC.json`, `data/abilities/TS.json`, `data/abilities/CSM.json`, `data/abilities/WE.json`, `data/abilities/EC.json`, `data/abilities/DG.json`, `data/abilities/QI.json`, `data/abilities/QT.json` (รวม enhancement) |
| กฎ Detachment / Army rule | `data/detachment-rules.json` |
| **Unique tag ของ Detachment** (MFM: "UNIQUE: PHOBOS" ใต้ชื่อ detachment; สองอันที่ tag เดียวกันอยู่ในกองทัพเดียวกันไม่ได้) | `data/detachment-unique.json` `{FACTION_ID: {ชื่อ detachment: TAG}}` อ่านตอน `npm run data` เป็น `DetachmentData.unique`; ตรวจใน `uniqueClash` / `validateList` (`src/engine/army.ts`) |
| **Stratagem ของ detachment** | `data/stratagems/SM.json`, `data/stratagems/ORK.json`, `data/stratagems/AC.json`, `data/stratagems/TS.json`, `data/stratagems/CSM.json`, `data/stratagems/WE.json`, `data/stratagems/EC.json`, `data/stratagems/DG.json`, `data/stratagems/QI.json`, `data/stratagems/QT.json` |
| Core rules, core stratagems (Command Re-roll ฯลฯ) | `data/core-rules.json` |
| Mission, secondary, terrain kind | `data/missions.json` |
| แผนที่ (layout, objective, ruin) | `data/layouts.json` |

## Stratagem (`data/stratagems/<FACTION>.json`)

key = ชื่อ stratagem ตามการ์ด (ตัวพิมพ์ใหญ่) หรือ `ชื่อ@Detachment` ถ้าชื่อซ้ำกัน
ถ้าไม่มี entry ระบบจะอ่านจากข้อความ EFFECT เอง (`src/rules-engine/stratagems.ts`) — เขียน entry เมื่ออ่านไม่ได้หรืออ่านผิด

```json
"ARMOUR OF CONTEMPT": { "buffs": ["enemyAp-1"] },
"KRAKEN ROUNDS": { "effects": [{ "attack": "ranged", "ap": 1 }, { "rangeBonus": 6 }] },
"FURIOUS DEDICATION": { "effects": [{ "chargeBonus": 2 }, { "attack": "melee", "attacks": 1 }], "until": "turn" },
"BREAKIN' HEADS": { "do": [{ "mortals": "D3" }, { "unshock": true }] },
"SQUAD TACTICS": { "do": [{ "move": "D6" }], "status": "partial", "note": "6\" ถ้าอยู่ใต้ Tactical Doctrine: ทำเอง" }
```

| ฟิลด์ | ความหมาย |
|---|---|
| `buffs` | buff ด่วน: `hit+1 wound+1 ap+1 lethal sustained1 devastating ignoresCover rerollHits rerollHits1 rerollWounds rerollWounds1` / ฝ่ายรับ `enemyHit-1 enemyWound-1 enemyAp-1 damage-1 fnp4 fnp5 fnp6 cover save+1` |
| `effects` | อะไรก็ได้ที่ ability ทำได้ (ดู `Effect` ใน `src/rules-engine/effects.ts`): `hit wound ap strength attacks damage reroll abilities if` (โจมตี), `defend: { hit, wound, woundIfStronger, ap, damage, fnp, inv, minHit, vs }` (โดนโจมตี), `move chargeBonus advanceBonus oc toughness mobile stealth riled eligible fightOnDeath rangeBonus forceDesperate …` |
| `do` | ทำทันที (ดู `Action` ใน `src/rules-engine/activations.ts`): `move`, `surge`, `mortals`, `heal`, `reserves`, `secure`, `unshock`, `shock`, `noCharge` … |
| `until` | `phase` (ค่าเริ่มต้น) / `turn` / `nextCommand` |
| `bot` | `attack` / `defend` / `never` — ปกติระบบเดาให้: มีผลกับการโจมตี = attack, มีผลตอนโดนโจมตี = defend |
| `status`, `note` | `auto` / `partial` / `manual` และข้อความบอกผู้เล่นว่าส่วนไหนต้องทำเอง (โชว์บนการ์ด stratagem) |

เงื่อนไขใน `if`: `targetMV targetCharacter targetInfantry targetFly targetBelowStarting targetOnObjective targetBattleShocked within:9 beyond:12 detActive:assault plasmaWeapon charged riled onObjective …` (ดู `cond()` ใน `effects.ts`)

**บอท** ใช้ stratagem ทุกตัวที่ `bot` เป็น `attack`/`defend` เอง: ลองใส่ผลแล้วคำนวณดาเมจที่คาดว่าจะทำได้/เสียไป ใช้ตัวที่คุ้ม CP ที่สุด ส่วน `do` (เดิน, reserves ฯลฯ) ผู้เล่นกดใช้จากหน้า Stratagem

TARGET ของ stratagem เช็กจาก keyword ตัวพิมพ์ใหญ่บนการ์ด (เช่น `That MEGANOBZ/NOBZ unit`) ถ้าหน่วยไม่ตรงจะใช้ไม่ได้

## Ability (`data/abilities/<FACTION>.json`)
key = ชื่อ ability (หรือ `ชื่อ@Datasheet`) ค่า: `effects` (เหมือนข้างบน + `scope: unit | model | led | aura | enemyAura`, `range`), `act` (ปุ่ม/trigger: `when`, `limit`, `target`, `do`) — ดูตัวอย่างในไฟล์

## Detachment (`data/detachment-rules.json`)
key = ชื่อ detachment: `effects`, `choice` (เลือก doctrine ฯลฯ), `grants` (ให้ ability กับหน่วย), `freeDie`, `auto`

Combat Doctrines (army rule ของ SM) อยู่ใน key `Combat Doctrines` — detachment เพิ่มจำนวนครั้งที่เลือกได้ด้วย `doctrineExtra` และบังคับ doctrine ให้หน่วยด้วย `doctrines` (เช่น Wrath of the Doomed)

Enhancement: เขียนกฎใน `data/abilities/<FACTION>.json` ด้วยชื่อ enhancement (ทำงานเหมือน ability ของตัวที่ถือ)

## Faction / datasheet ใหม่
1. `npm run data -- --fetch` ดึงข้อมูลล่าสุดจาก Wahapedia (หรือวาง CSV ใน `data/raw`)
2. แก้ค่าที่ผิดด้วย `data/overrides/<FACTION>.json`
3. เพิ่ม `data/abilities/<FACTION>.json` และ `data/stratagems/<FACTION>.json` แล้ว import ใน `src/rules-engine/effects.ts` (`FACTION_RULES`) และ `src/rules-engine/stratagems.ts` (`BOOKS`)
4. กฎ detachment ใส่ใน `data/detachment-rules.json` (key = ชื่อ detachment, `auto` = `full` / `partial` / `manual`)
5. (ไม่บังคับ) ทัพสำเร็จรูปให้เลือกตอน New battle: เพิ่มใน `PRESETS` ของ `src/ui/presets.ts` (key = faction id)

หน้าแรก (รายการทัพ), หน้า New battle, ตัวจัดทัพ และเกม ใช้ได้กับทุก faction อยู่แล้ว: เพิ่มข้อมูลตามข้างบนแล้ว `npm test` + `npm run build` จบ ไม่ต้องแก้ UI

## รูปภาพหน่วย
ดู `public/images/README.md`
