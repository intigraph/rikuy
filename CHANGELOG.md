# Changelog

## [0.10.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.5...rikuy-v0.10.1) (2026-12-16)


### Features

* add repository-owned pointer pendant source ([#3](https://github.com/intigraph/rikuy/issues/3)) ([67b6c95](https://github.com/intigraph/rikuy/commit/67b6c95837d60f88aa5217c16b7ebdc6f4c1de07))
* bind Ask decisions to atomic Seeds settlement ([#30](https://github.com/intigraph/rikuy/issues/30)) ([6c4765c](https://github.com/intigraph/rikuy/commit/6c4765c2e8063f7a7ac64e97b553e48df30df413))
* **brief:** consolidate Today source with a retained legacy route ([#27](https://github.com/intigraph/rikuy/issues/27)) ([3ee94bc](https://github.com/intigraph/rikuy/commit/3ee94bc2409eab4c9cdbe435768c9381721819b6))
* **brief:** show admitted observed PR flow summary ([#25](https://github.com/intigraph/rikuy/issues/25)) ([6773a2a](https://github.com/intigraph/rikuy/commit/6773a2a5164bdb3ca0ffecb11184d84a31761f7f))
* **console:** console look on the demo with contrast and motion checks (aegis-xwm C) ([#42](https://github.com/intigraph/rikuy/issues/42)) ([e22d188](https://github.com/intigraph/rikuy/commit/e22d188cbf963038de706596cd45ef60a4492c39))
* **deck:** add explicitly configured curator HTTP adapters ([#23](https://github.com/intigraph/rikuy/issues/23)) ([8c92f8d](https://github.com/intigraph/rikuy/commit/8c92f8d311ec955208de489a7fcd2daa92bbb6de))
* **deck:** show acknowledgement delivery states ([#68](https://github.com/intigraph/rikuy/issues/68)) ([be05d1a](https://github.com/intigraph/rikuy/commit/be05d1ae380bbfe3e59170aa8623f8daa8ea30b0))
* **deck:** typed, actionable reasons instead of generic UNKNOWN for stale, foreign and expired links ([#80](https://github.com/intigraph/rikuy/issues/80)) ([9d996fd](https://github.com/intigraph/rikuy/commit/9d996fd0649677b9a80fc87300a79daf3fe7a8d8))
* **economics:** show measured ephemeral job counts and budget endings ([#28](https://github.com/intigraph/rikuy/issues/28)) ([8b93084](https://github.com/intigraph/rikuy/commit/8b9308468085adffd0c7b4d55a80f271cf4b91ba))
* **enroll:** accept synced (backup-eligible) passkeys and report BE/BS ([#62](https://github.com/intigraph/rikuy/issues/62)) ([3b0f6c3](https://github.com/intigraph/rikuy/commit/3b0f6c30c5d799e957314424312ad1725f4b4dbb))
* **layout:** load screen order from bounded layout records ([#69](https://github.com/intigraph/rikuy/issues/69)) ([0ed2b0e](https://github.com/intigraph/rikuy/commit/0ed2b0e487357933634949decd0b84b9394ffd4d))
* **metrics:** add guarded Metrics tab with layout fallback ([#64](https://github.com/intigraph/rikuy/issues/64)) ([348865f](https://github.com/intigraph/rikuy/commit/348865ff7a698fcdaceb52a280d86cd154016550))
* persist the released native replica across reloads ([#59](https://github.com/intigraph/rikuy/issues/59)) ([079c037](https://github.com/intigraph/rikuy/commit/079c037f218f3f603ecb7e10160f9f10ee01ae2f))
* prepare Ask admission with explicit pins and offline controls ([#31](https://github.com/intigraph/rikuy/issues/31)) ([e0e3668](https://github.com/intigraph/rikuy/commit/e0e36684c9822d6572767f3876f082c595849b02))
* **spend:** add disabled per-item token coverage panel ([#77](https://github.com/intigraph/rikuy/issues/77)) ([0b3761c](https://github.com/intigraph/rikuy/commit/0b3761c953bcf8c5eb13e9e5530b4001464cbecd))
* surface typed overseer Asks in Today ([#29](https://github.com/intigraph/rikuy/issues/29)) ([e0f6f17](https://github.com/intigraph/rikuy/commit/e0f6f173685c4abc5f9a6a745d05a5a8e54122e5))
* **today:** add opt-in count-only web push client ([#67](https://github.com/intigraph/rikuy/issues/67)) ([220faab](https://github.com/intigraph/rikuy/commit/220faabe22c20faa05c3de53c723d5c059439906))
* **today:** console look on the served Today page (stage 1 part D) ([#45](https://github.com/intigraph/rikuy/issues/45)) ([8eeb825](https://github.com/intigraph/rikuy/commit/8eeb825185565b00e7e44b5da7b97f9214acf346))
* **today:** decision buttons on every Needs-you card, signed or disabled ([#41](https://github.com/intigraph/rikuy/issues/41)) ([713f795](https://github.com/intigraph/rikuy/commit/713f795d4a8ed7f0d7298a15ccebed930b2a306f))
* **today:** hand off exact Ask requests to the signing Deck ([#73](https://github.com/intigraph/rikuy/issues/73)) ([cad79b2](https://github.com/intigraph/rikuy/commit/cad79b27daa037bc7e92c2d48d861ffeb61ebc32))
* **today:** record plain Ask choices with confirmation ([#88](https://github.com/intigraph/rikuy/issues/88)) ([f4f056f](https://github.com/intigraph/rikuy/commit/f4f056f5aea7b0c520b987ba878b0b0ff7ec9f3c))
* verify native Ask receipts through a read-only process ([#34](https://github.com/intigraph/rikuy/issues/34)) ([37f723d](https://github.com/intigraph/rikuy/commit/37f723df93513bddf400f41005e0f77487b00deb))


### Bug Fixes

* accept Rikuy component tags in pendant publication ([#17](https://github.com/intigraph/rikuy/issues/17)) ([489cefb](https://github.com/intigraph/rikuy/commit/489cefb34841efaeb870e1cac67e9dcf11646dc1))
* **deck:** bound item joins and preserve full status identity ([#33](https://github.com/intigraph/rikuy/issues/33)) ([1ad4a39](https://github.com/intigraph/rikuy/commit/1ad4a395e8a7085549b52295b9d9d2f6f38ece1d))
* **deck:** clarify empty selection and signing availability ([#78](https://github.com/intigraph/rikuy/issues/78)) ([0ce63ea](https://github.com/intigraph/rikuy/commit/0ce63ea8ba35d27320df15e9f2fefd0cc39883da))
* **deck:** hand off curated requests without settlement ([#79](https://github.com/intigraph/rikuy/issues/79)) ([fd53d7c](https://github.com/intigraph/rikuy/commit/fd53d7cf782038cea8a254056fcaece923d6e1d9))
* **deck:** preserve verified request on storage failure ([#83](https://github.com/intigraph/rikuy/issues/83)) ([c6c079b](https://github.com/intigraph/rikuy/commit/c6c079bee554ad011d482fd108abc63152194dfb))
* **deck:** qualify native fixture against Quipu 0.19.10 ([#71](https://github.com/intigraph/rikuy/issues/71)) ([eff1073](https://github.com/intigraph/rikuy/commit/eff10735f2845d8bc767afe218b8094de7d04ef4))
* **demo:** serve the brief with its sample rows at the demo root ([bd16498](https://github.com/intigraph/rikuy/commit/bd16498703a766b00197735925c4070a0068153f))
* keep browser dependency provisioning out of test runs ([#35](https://github.com/intigraph/rikuy/issues/35)) ([349f10d](https://github.com/intigraph/rikuy/commit/349f10d145825295d63be9940645347adb73c42e))
* **knowledge:** regenerate source witnesses during builds ([#74](https://github.com/intigraph/rikuy/issues/74)) ([50752e6](https://github.com/intigraph/rikuy/commit/50752e6ed477f5de5b245beda4fe009d4c2de7c8))
* **metrics:** bound weekly counts with certified board aggregates ([#106](https://github.com/intigraph/rikuy/issues/106)) ([710a723](https://github.com/intigraph/rikuy/commit/710a7237fb51ef012ed14d40c4abbdcfd43d3e06))
* **metrics:** read bounded weekly board counts ([#94](https://github.com/intigraph/rikuy/issues/94)) ([3a5c5af](https://github.com/intigraph/rikuy/commit/3a5c5af40fe03f0c73b5e07ed73ee6823753c31d))
* **pendant:** align public names with the receiver contract ([61d5b77](https://github.com/intigraph/rikuy/commit/61d5b776456a2d9f72f88355c851955e578a734e))
* **pendant:** align public names with the receiver contract ([8786fb0](https://github.com/intigraph/rikuy/commit/8786fb048daff2370055c253e6ee1c5657ff52f3))
* **pendant:** preserve public policy and stable entity names ([#22](https://github.com/intigraph/rikuy/issues/22)) ([bdd1a49](https://github.com/intigraph/rikuy/commit/bdd1a49d7ea8cadd1dfc6fa3bbad0b3bb594bf4f))
* **share:** pin a private embedding provider for repository builds ([#20](https://github.com/intigraph/rikuy/issues/20)) ([047dc9c](https://github.com/intigraph/rikuy/commit/047dc9ca7c55a4a0b3f983d0e8d78c30e3bea81f))
* **share:** surface the failing tool's stderr when a publish command fails ([80024e4](https://github.com/intigraph/rikuy/commit/80024e443907eea74eee6096d2f99c37d5f4c57d))
* **share:** surface the failing tool's stderr when a publish command fails ([e2b693d](https://github.com/intigraph/rikuy/commit/e2b693dae25342369d147b95c71c131dd63bc871))
* **stats:** restart snapshot reads and retain stale metrics ([b340218](https://github.com/intigraph/rikuy/commit/b34021879d5de0cc02ac407edc4eb2171a1cb5e0))
* **stats:** restart snapshot reads and retain stale metrics ([dcdf0c8](https://github.com/intigraph/rikuy/commit/dcdf0c822361d1ded8894f421d4d2a9a825d13af))
* **today:** a malformed Ask marks its own card, not the whole Needs-you panel ([#58](https://github.com/intigraph/rikuy/issues/58)) ([9f6ac0a](https://github.com/intigraph/rikuy/commit/9f6ac0a9ba2a14715ff6c1d1fb0b6eb3c048e6bb))
* **today:** an overflowing deploy window shows a live lower bound, not Unavailable ([#57](https://github.com/intigraph/rikuy/issues/57)) ([cc7adce](https://github.com/intigraph/rikuy/commit/cc7adce29d28412e48d84c12bff642bff3f9d467))
* **today:** batch Ask card detail and request reads ([#85](https://github.com/intigraph/rikuy/issues/85)) ([b131fb5](https://github.com/intigraph/rikuy/commit/b131fb5bfd751b3384dba3ef856292818e324767))
* **today:** bound decision admission and version query identities ([effe477](https://github.com/intigraph/rikuy/commit/effe477b803da23682a8be534d2cbc45f5283c3f))
* **today:** bound decision checks to six seconds and retry reads safely ([#101](https://github.com/intigraph/rikuy/issues/101)) ([5ed233e](https://github.com/intigraph/rikuy/commit/5ed233ef0d2a7e4b9c70d86226ae5ef2224c16c6))
* **today:** collapse the held-work wall to owners that hold work ([#49](https://github.com/intigraph/rikuy/issues/49)) ([8a7e834](https://github.com/intigraph/rikuy/commit/8a7e8342a95275d840a0104886162c9082971513))
* **today:** font-robust phone layout keeps all tabs, the P0 count and three asks on the first screen ([#55](https://github.com/intigraph/rikuy/issues/55)) ([c1eda5c](https://github.com/intigraph/rikuy/commit/c1eda5cd06e76fbe20aa0d8039644c5b1526951c))
* **today:** isolate malformed request batch rows ([#91](https://github.com/intigraph/rikuy/issues/91)) ([136dc1f](https://github.com/intigraph/rikuy/commit/136dc1f20697a9f73b85ef613253bdf4e45706fb))
* **today:** keep decided asks locked across feed refreshes ([81f92f6](https://github.com/intigraph/rikuy/commit/81f92f66a4e75a832207365ecc406fbba8aefb90))
* **today:** keep decided asks locked across feed refreshes ([e18b814](https://github.com/intigraph/rikuy/commit/e18b8140bcfa1dada14103842a185ef82ecfe287))
* **today:** More reveals the full signing reason on a phone ([#56](https://github.com/intigraph/rikuy/issues/56)) ([2fc386d](https://github.com/intigraph/rikuy/commit/2fc386d7bc68de767e49b90f6017a28800d93fcb))
* **today:** Needs-you cards show priority, age and owner inline and state the order ([#47](https://github.com/intigraph/rikuy/issues/47)) ([f8537ee](https://github.com/intigraph/rikuy/commit/f8537eec691a15c0ad493388737ffa782b47fd52))
* **today:** pin the Asks panel to daily_brief_asks_v5 ([7f629a6](https://github.com/intigraph/rikuy/commit/7f629a6c0780c20204ca026dd7b0c05f14b112c1))
* **today:** pin the Asks panel to daily_brief_asks_v5 ([cb5da83](https://github.com/intigraph/rikuy/commit/cb5da83595ceae930441532af2936ef9af2b4e90))
* **today:** preserve signed decimal ranks and flag unreadable ranks on cards ([#102](https://github.com/intigraph/rikuy/issues/102)) ([0f045d6](https://github.com/intigraph/rikuy/commit/0f045d61227e51b642c43138e929dbb539fef595))
* **today:** preserve signed handoffs and explain refusals ([#87](https://github.com/intigraph/rikuy/issues/87)) ([65d2598](https://github.com/intigraph/rikuy/commit/65d2598f4b41c3c262d9454141914bdca16b5c19))
* **today:** Priority work and Deployments counts match the rows shown ([#48](https://github.com/intigraph/rikuy/issues/48)) ([e11eb03](https://github.com/intigraph/rikuy/commit/e11eb0319eba4891e266450bab3ff9e13c9678c3))
* **today:** read Ask options through daily_brief_ask_item_v2 (status OPTIONAL+BOUND) ([#44](https://github.com/intigraph/rikuy/issues/44)) ([79f7627](https://github.com/intigraph/rikuy/commit/79f7627fdef26cbd95e33754204f732f0313f3ed))
* **today:** read held-work titles, only for rows on screen (supersedes [#52](https://github.com/intigraph/rikuy/issues/52)) ([#54](https://github.com/intigraph/rikuy/issues/54)) ([3d744bf](https://github.com/intigraph/rikuy/commit/3d744bfa7dc2cb356fb701a055ae67adc5f2504c))
* **today:** resolve plain choice admission states ([cff66e8](https://github.com/intigraph/rikuy/commit/cff66e886d16d1f31b28bbf57dfd743396f4beff))
* **today:** resolve plain choice admission states ([53360da](https://github.com/intigraph/rikuy/commit/53360da0f88059413830426b78a2c3d7b41f29cd))
* **today:** retain admission failure diagnostics ([e8b3070](https://github.com/intigraph/rikuy/commit/e8b30705a8cde3e7aa4419738a248da10df3d811))
* **today:** slim Asks to daily_brief_asks_v6 and titles to v2 (aegis-edu.3) ([#40](https://github.com/intigraph/rikuy/issues/40)) ([b5da144](https://github.com/intigraph/rikuy/commit/b5da144a023905c0f0efb4da0ace53c8965043e7))
* **today:** spaced-only title choices, no auto re-read of failed cards, adapter docs (aegis-d3rd) ([#43](https://github.com/intigraph/rikuy/issues/43)) ([57fc601](https://github.com/intigraph/rikuy/commit/57fc601b93fe4051759f8e42ec40c7aa6a2c36fa))


### Performance Improvements

* **today:** bind the Ask item decision read to the seed IRI ([#99](https://github.com/intigraph/rikuy/issues/99)) ([28e8339](https://github.com/intigraph/rikuy/commit/28e8339432eba4d59127e7f7fa1cbf5a24f93545))
* **today:** filter decision writers before joining batch comments to their items ([#104](https://github.com/intigraph/rikuy/issues/104)) ([803442b](https://github.com/intigraph/rikuy/commit/803442b64046a021575066d4b2a8d46315ff5524))
* **today:** select active priorities before expanding display fields ([#105](https://github.com/intigraph/rikuy/issues/105)) ([2d1000d](https://github.com/intigraph/rikuy/commit/2d1000d1128a09175cc403062819377810599703))

## [0.10.5](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.4...rikuy-v0.10.5) (2026-12-14)


### Bug Fixes

* **metrics:** bound weekly counts with certified board aggregates ([#106](https://github.com/intigraph/rikuy/issues/106)) ([710a723](https://github.com/intigraph/rikuy/commit/710a7237fb51ef012ed14d40c4abbdcfd43d3e06))
* **today:** keep questions with negative decimal ranks in numeric order and show “Rank unknown” for unreadable ranks ([#102](https://github.com/intigraph/rikuy/issues/102)) ([0f045d6](https://github.com/intigraph/rikuy/commit/0f045d61227e51b642c43138e929dbb539fef595))


### Performance Improvements

* **today:** filter decision writers before joining batch comments to their items ([#104](https://github.com/intigraph/rikuy/issues/104)) ([803442b](https://github.com/intigraph/rikuy/commit/803442b64046a021575066d4b2a8d46315ff5524))
* **today:** select active priorities before expanding display fields ([#105](https://github.com/intigraph/rikuy/issues/105)) ([2d1000d](https://github.com/intigraph/rikuy/commit/2d1000d1128a09175cc403062819377810599703))

## [0.10.4](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.3...rikuy-v0.10.4) (2026-12-12)


### Bug Fixes

* **today:** bound decision checks to six seconds and retry reads safely ([#101](https://github.com/intigraph/rikuy/issues/101)) ([5ed233e](https://github.com/intigraph/rikuy/commit/5ed233ef0d2a7e4b9c70d86226ae5ef2224c16c6))


### Performance Improvements

* **today:** bind the Ask item decision read to the seed IRI ([#99](https://github.com/intigraph/rikuy/issues/99)) ([28e8339](https://github.com/intigraph/rikuy/commit/28e8339432eba4d59127e7f7fa1cbf5a24f93545))

## [0.10.3](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.2...rikuy-v0.10.3) (2026-12-12)


### Bug Fixes

* **today:** bound decision admission and version query identities ([effe477](https://github.com/intigraph/rikuy/commit/effe477b803da23682a8be534d2cbc45f5283c3f))
* **today:** keep decided asks locked across feed refreshes ([81f92f6](https://github.com/intigraph/rikuy/commit/81f92f66a4e75a832207365ecc406fbba8aefb90))
* **today:** keep decided asks locked across feed refreshes ([e18b814](https://github.com/intigraph/rikuy/commit/e18b8140bcfa1dada14103842a185ef82ecfe287))
* **today:** resolve plain choice admission states ([cff66e8](https://github.com/intigraph/rikuy/commit/cff66e886d16d1f31b28bbf57dfd743396f4beff))
* **today:** resolve plain choice admission states ([53360da](https://github.com/intigraph/rikuy/commit/53360da0f88059413830426b78a2c3d7b41f29cd))
* **today:** retain admission failure diagnostics ([e8b3070](https://github.com/intigraph/rikuy/commit/e8b30705a8cde3e7aa4419738a248da10df3d811))

## [0.10.2](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.1...rikuy-v0.10.2) (2026-12-11)


### Bug Fixes

* **metrics:** read bounded weekly board counts ([#94](https://github.com/intigraph/rikuy/issues/94)) ([3a5c5af](https://github.com/intigraph/rikuy/commit/3a5c5af40fe03f0c73b5e07ed73ee6823753c31d))
* **pendant:** align public names with the receiver contract ([61d5b77](https://github.com/intigraph/rikuy/commit/61d5b776456a2d9f72f88355c851955e578a734e))

## [0.10.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.0...rikuy-v0.10.1) (2026-12-11)


### Bug Fixes

* **today:** isolate malformed request batch rows ([#91](https://github.com/intigraph/rikuy/issues/91)) ([136dc1f](https://github.com/intigraph/rikuy/commit/136dc1f20697a9f73b85ef613253bdf4e45706fb))

## [0.10.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.9.1...rikuy-v0.10.0) (2026-12-10)


### Features

* **today:** record plain Ask choices with confirmation ([#88](https://github.com/intigraph/rikuy/issues/88)) ([f4f056f](https://github.com/intigraph/rikuy/commit/f4f056f5aea7b0c520b987ba878b0b0ff7ec9f3c))


### Bug Fixes

* **today:** preserve signed handoffs and explain refusals ([#87](https://github.com/intigraph/rikuy/issues/87)) ([65d2598](https://github.com/intigraph/rikuy/commit/65d2598f4b41c3c262d9454141914bdca16b5c19))

## [0.9.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.9.0...rikuy-v0.9.1) (2026-12-10)


### Bug Fixes

* **today:** batch Ask card detail and request reads ([#85](https://github.com/intigraph/rikuy/issues/85)) ([b131fb5](https://github.com/intigraph/rikuy/commit/b131fb5bfd751b3384dba3ef856292818e324767))

## [0.9.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.8.0...rikuy-v0.9.0) (2026-12-10)


### Features

* **deck:** typed, actionable reasons instead of generic UNKNOWN for stale, foreign and expired links ([#80](https://github.com/intigraph/rikuy/issues/80)) ([9d996fd](https://github.com/intigraph/rikuy/commit/9d996fd0649677b9a80fc87300a79daf3fe7a8d8))


### Bug Fixes

* **deck:** preserve verified request on storage failure ([#83](https://github.com/intigraph/rikuy/issues/83)) ([c6c079b](https://github.com/intigraph/rikuy/commit/c6c079bee554ad011d482fd108abc63152194dfb))

## [0.8.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.7.0...rikuy-v0.8.0) (2026-12-07)


### Features

* **spend:** add disabled per-item token coverage panel ([#77](https://github.com/intigraph/rikuy/issues/77)) ([0b3761c](https://github.com/intigraph/rikuy/commit/0b3761c953bcf8c5eb13e9e5530b4001464cbecd))
* **today:** hand off exact Ask requests to the signing Deck ([#73](https://github.com/intigraph/rikuy/issues/73)) ([cad79b2](https://github.com/intigraph/rikuy/commit/cad79b27daa037bc7e92c2d48d861ffeb61ebc32))


### Bug Fixes

* **deck:** clarify empty selection and signing availability ([#78](https://github.com/intigraph/rikuy/issues/78)) ([0ce63ea](https://github.com/intigraph/rikuy/commit/0ce63ea8ba35d27320df15e9f2fefd0cc39883da))
* **deck:** hand off curated requests without settlement ([#79](https://github.com/intigraph/rikuy/issues/79)) ([fd53d7c](https://github.com/intigraph/rikuy/commit/fd53d7cf782038cea8a254056fcaece923d6e1d9))
* **deck:** qualify native fixture against Quipu 0.19.10 ([#71](https://github.com/intigraph/rikuy/issues/71)) ([eff1073](https://github.com/intigraph/rikuy/commit/eff10735f2845d8bc767afe218b8094de7d04ef4))
* **knowledge:** regenerate source witnesses during builds ([#74](https://github.com/intigraph/rikuy/issues/74)) ([50752e6](https://github.com/intigraph/rikuy/commit/50752e6ed477f5de5b245beda4fe009d4c2de7c8))

## [0.7.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.6.0...rikuy-v0.7.0) (2026-12-02)


### Features

* **layout:** load screen order from bounded layout records ([#69](https://github.com/intigraph/rikuy/issues/69)) ([0ed2b0e](https://github.com/intigraph/rikuy/commit/0ed2b0e487357933634949decd0b84b9394ffd4d))

## [0.6.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.5.0...rikuy-v0.6.0) (2026-12-02)


### Features

* **deck:** show acknowledgement delivery states ([#68](https://github.com/intigraph/rikuy/issues/68)) ([be05d1a](https://github.com/intigraph/rikuy/commit/be05d1ae380bbfe3e59170aa8623f8daa8ea30b0))
* **metrics:** add guarded Metrics tab with layout fallback ([#64](https://github.com/intigraph/rikuy/issues/64)) ([348865f](https://github.com/intigraph/rikuy/commit/348865ff7a698fcdaceb52a280d86cd154016550))
* **today:** add opt-in count-only web push client ([#67](https://github.com/intigraph/rikuy/issues/67)) ([220faab](https://github.com/intigraph/rikuy/commit/220faabe22c20faa05c3de53c723d5c059439906))

## [0.5.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.4.0...rikuy-v0.5.0) (2026-11-29)


### Features

* **console:** console look on the demo with contrast and motion checks (aegis-xwm C) ([#42](https://github.com/intigraph/rikuy/issues/42)) ([e22d188](https://github.com/intigraph/rikuy/commit/e22d188cbf963038de706596cd45ef60a4492c39))
* **enroll:** accept synced (backup-eligible) passkeys and report BE/BS ([#62](https://github.com/intigraph/rikuy/issues/62)) ([3b0f6c3](https://github.com/intigraph/rikuy/commit/3b0f6c30c5d799e957314424312ad1725f4b4dbb))
* persist the released native replica across reloads ([#59](https://github.com/intigraph/rikuy/issues/59)) ([079c037](https://github.com/intigraph/rikuy/commit/079c037f218f3f603ecb7e10160f9f10ee01ae2f))
* **today:** console look on the served Today page (stage 1 part D) ([#45](https://github.com/intigraph/rikuy/issues/45)) ([8eeb825](https://github.com/intigraph/rikuy/commit/8eeb825185565b00e7e44b5da7b97f9214acf346))
* **today:** decision buttons on every Needs-you card, signed or disabled ([#41](https://github.com/intigraph/rikuy/issues/41)) ([713f795](https://github.com/intigraph/rikuy/commit/713f795d4a8ed7f0d7298a15ccebed930b2a306f))


### Bug Fixes

* **demo:** serve the brief with its sample rows at the demo root ([bd16498](https://github.com/intigraph/rikuy/commit/bd16498703a766b00197735925c4070a0068153f))
* **share:** surface the failing tool's stderr when a publish command fails ([80024e4](https://github.com/intigraph/rikuy/commit/80024e443907eea74eee6096d2f99c37d5f4c57d))
* **share:** surface the failing tool's stderr when a publish command fails ([e2b693d](https://github.com/intigraph/rikuy/commit/e2b693dae25342369d147b95c71c131dd63bc871))
* **stats:** restart snapshot reads and retain stale metrics ([b340218](https://github.com/intigraph/rikuy/commit/b34021879d5de0cc02ac407edc4eb2171a1cb5e0))
* **stats:** restart snapshot reads and retain stale metrics ([dcdf0c8](https://github.com/intigraph/rikuy/commit/dcdf0c822361d1ded8894f421d4d2a9a825d13af))
* **today:** a malformed Ask marks its own card, not the whole Needs-you panel ([#58](https://github.com/intigraph/rikuy/issues/58)) ([9f6ac0a](https://github.com/intigraph/rikuy/commit/9f6ac0a9ba2a14715ff6c1d1fb0b6eb3c048e6bb))
* **today:** an overflowing deploy window shows a live lower bound, not Unavailable ([#57](https://github.com/intigraph/rikuy/issues/57)) ([cc7adce](https://github.com/intigraph/rikuy/commit/cc7adce29d28412e48d84c12bff642bff3f9d467))
* **today:** collapse the held-work wall to owners that hold work ([#49](https://github.com/intigraph/rikuy/issues/49)) ([8a7e834](https://github.com/intigraph/rikuy/commit/8a7e8342a95275d840a0104886162c9082971513))
* **today:** font-robust phone layout keeps all tabs, the P0 count and three asks on the first screen ([#55](https://github.com/intigraph/rikuy/issues/55)) ([c1eda5c](https://github.com/intigraph/rikuy/commit/c1eda5cd06e76fbe20aa0d8039644c5b1526951c))
* **today:** More reveals the full signing reason on a phone ([#56](https://github.com/intigraph/rikuy/issues/56)) ([2fc386d](https://github.com/intigraph/rikuy/commit/2fc386d7bc68de767e49b90f6017a28800d93fcb))
* **today:** Needs-you cards show priority, age and owner inline and state the order ([#47](https://github.com/intigraph/rikuy/issues/47)) ([f8537ee](https://github.com/intigraph/rikuy/commit/f8537eec691a15c0ad493388737ffa782b47fd52))
* **today:** pin the Asks panel to daily_brief_asks_v5 ([7f629a6](https://github.com/intigraph/rikuy/commit/7f629a6c0780c20204ca026dd7b0c05f14b112c1))
* **today:** pin the Asks panel to daily_brief_asks_v5 ([cb5da83](https://github.com/intigraph/rikuy/commit/cb5da83595ceae930441532af2936ef9af2b4e90))
* **today:** Priority work and Deployments counts match the rows shown ([#48](https://github.com/intigraph/rikuy/issues/48)) ([e11eb03](https://github.com/intigraph/rikuy/commit/e11eb0319eba4891e266450bab3ff9e13c9678c3))
* **today:** read Ask options through daily_brief_ask_item_v2 (status OPTIONAL+BOUND) ([#44](https://github.com/intigraph/rikuy/issues/44)) ([79f7627](https://github.com/intigraph/rikuy/commit/79f7627fdef26cbd95e33754204f732f0313f3ed))
* **today:** read held-work titles, only for rows on screen (supersedes [#52](https://github.com/intigraph/rikuy/issues/52)) ([#54](https://github.com/intigraph/rikuy/issues/54)) ([3d744bf](https://github.com/intigraph/rikuy/commit/3d744bfa7dc2cb356fb701a055ae67adc5f2504c))
* **today:** slim Asks to daily_brief_asks_v6 and titles to v2 (aegis-edu.3) ([#40](https://github.com/intigraph/rikuy/issues/40)) ([b5da144](https://github.com/intigraph/rikuy/commit/b5da144a023905c0f0efb4da0ace53c8965043e7))
* **today:** spaced-only title choices, no auto re-read of failed cards, adapter docs (aegis-d3rd) ([#43](https://github.com/intigraph/rikuy/issues/43)) ([57fc601](https://github.com/intigraph/rikuy/commit/57fc601b93fe4051759f8e42ec40c7aa6a2c36fa))

## [0.4.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.3.0...rikuy-v0.4.0) (2026-11-23)


### Features

* bind Ask decisions to atomic Seeds settlement ([#30](https://github.com/intigraph/rikuy/issues/30)) ([6c4765c](https://github.com/intigraph/rikuy/commit/6c4765c2e8063f7a7ac64e97b553e48df30df413))
* **brief:** consolidate Today source with a retained legacy route ([#27](https://github.com/intigraph/rikuy/issues/27)) ([3ee94bc](https://github.com/intigraph/rikuy/commit/3ee94bc2409eab4c9cdbe435768c9381721819b6))
* **brief:** show admitted observed PR flow summary ([#25](https://github.com/intigraph/rikuy/issues/25)) ([6773a2a](https://github.com/intigraph/rikuy/commit/6773a2a5164bdb3ca0ffecb11184d84a31761f7f))
* **economics:** show measured ephemeral job counts and budget endings ([#28](https://github.com/intigraph/rikuy/issues/28)) ([8b93084](https://github.com/intigraph/rikuy/commit/8b9308468085adffd0c7b4d55a80f271cf4b91ba))
* prepare Ask admission with explicit pins and offline controls ([#31](https://github.com/intigraph/rikuy/issues/31)) ([e0e3668](https://github.com/intigraph/rikuy/commit/e0e36684c9822d6572767f3876f082c595849b02))
* surface typed overseer Asks in Today ([#29](https://github.com/intigraph/rikuy/issues/29)) ([e0f6f17](https://github.com/intigraph/rikuy/commit/e0f6f173685c4abc5f9a6a745d05a5a8e54122e5))
* verify native Ask receipts through a read-only process ([#34](https://github.com/intigraph/rikuy/issues/34)) ([37f723d](https://github.com/intigraph/rikuy/commit/37f723df93513bddf400f41005e0f77487b00deb))


### Bug Fixes

* **deck:** bound item joins and preserve full status identity ([#33](https://github.com/intigraph/rikuy/issues/33)) ([1ad4a39](https://github.com/intigraph/rikuy/commit/1ad4a395e8a7085549b52295b9d9d2f6f38ece1d))
* keep browser dependency provisioning out of test runs ([#35](https://github.com/intigraph/rikuy/issues/35)) ([349f10d](https://github.com/intigraph/rikuy/commit/349f10d145825295d63be9940645347adb73c42e))

## [0.3.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.2.2...rikuy-v0.3.0) (2026-11-08)


### Features

* **deck:** add explicitly configured curator HTTP adapters ([#23](https://github.com/intigraph/rikuy/issues/23)) ([8c92f8d](https://github.com/intigraph/rikuy/commit/8c92f8d311ec955208de489a7fcd2daa92bbb6de))

## [0.2.2](https://github.com/intigraph/rikuy/compare/rikuy-v0.2.1...rikuy-v0.2.2) (2026-11-05)


### Bug Fixes

* **pendant:** preserve public policy and stable entity names ([#22](https://github.com/intigraph/rikuy/issues/22)) ([bdd1a49](https://github.com/intigraph/rikuy/commit/bdd1a49d7ea8cadd1dfc6fa3bbad0b3bb594bf4f))
* **share:** pin a private embedding provider for repository builds ([#20](https://github.com/intigraph/rikuy/issues/20)) ([047dc9c](https://github.com/intigraph/rikuy/commit/047dc9ca7c55a4a0b3f983d0e8d78c30e3bea81f))

## [0.2.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.2.0...rikuy-v0.2.1) (2026-11-05)


### Bug Fixes

* accept Rikuy component tags in pendant publication ([#17](https://github.com/intigraph/rikuy/issues/17)) ([489cefb](https://github.com/intigraph/rikuy/commit/489cefb34841efaeb870e1cac67e9dcf11646dc1))

## [0.2.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.1.0...rikuy-v0.2.0) (2026-11-04)


### Features

* add repository-owned pointer pendant source ([#3](https://github.com/intigraph/rikuy/issues/3)) ([67b6c95](https://github.com/intigraph/rikuy/commit/67b6c95837d60f88aa5217c16b7ebdc6f4c1de07))

## 0.1.0

- Static Brief client, bounded transports, snapshot explorer and disabled experimental readers.
