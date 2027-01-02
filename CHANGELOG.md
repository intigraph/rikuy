# Changelog

## [0.18.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.17.3...rikuy-v0.18.0) (2027-01-02)


### Features

* **brief:** count a verified signed answer without a second transition ([#204](https://github.com/intigraph/rikuy/issues/204)) ([dd647ea](https://github.com/intigraph/rikuy/commit/dd647ea29d6dc9bd8db2d85e392529f85d13f30e))
* **curator:** renew signable requests for every open Ask ([#203](https://github.com/intigraph/rikuy/issues/203)) ([957220e](https://github.com/intigraph/rikuy/commit/957220eb15ca30b6d4930f4ec75b0463bb949214))
* **theme:** create a standalone starter from a pinned theme release ([#194](https://github.com/intigraph/rikuy/issues/194)) ([5f6d127](https://github.com/intigraph/rikuy/commit/5f6d1273adb4f13686399bebc8dd4e264af04d67))
* **today:** recognise plain job names ([#200](https://github.com/intigraph/rikuy/issues/200)) ([b67b5b1](https://github.com/intigraph/rikuy/commit/b67b5b15559bd2b75b3b90fe69be57b99169799d))
* **today:** show the full reply consequence and one featured question above trends ([#196](https://github.com/intigraph/rikuy/issues/196)) ([bba8333](https://github.com/intigraph/rikuy/commit/bba8333fbadf4490d266b762f93f0a7a6563b4b7))


### Bug Fixes

* **admission:** refuse drifted queries, failed cost evidence and placeholder rollback ([#202](https://github.com/intigraph/rikuy/issues/202)) ([b814ddc](https://github.com/intigraph/rikuy/commit/b814ddc65df6359b706956f75c713a1cf43a47a0))
* **deck:** label comments and explain the next step for each decision state ([#190](https://github.com/intigraph/rikuy/issues/190)) ([34c85c1](https://github.com/intigraph/rikuy/commit/34c85c19b6e7f4f9a211c332f454bdd0b385baff))
* **deck:** link published requests of any type and show signing terms ([#205](https://github.com/intigraph/rikuy/issues/205)) ([60013cd](https://github.com/intigraph/rikuy/commit/60013cd8a5b7a2354434c5e53fb5e57e01073b49))
* **deck:** read the recommendation after the decision and refuse an empty grant reply ([#206](https://github.com/intigraph/rikuy/issues/206)) ([f6b1897](https://github.com/intigraph/rikuy/commit/f6b18970a43cf7f415e3a5542a066c46f2bda372))
* **deck:** renew edited questions and isolate pending signatures ([#209](https://github.com/intigraph/rikuy/issues/209)) ([a22b68a](https://github.com/intigraph/rikuy/commit/a22b68a16361525a288c1a40449029537fe55e31))
* **enroll:** explain signing key setup and registration ([#192](https://github.com/intigraph/rikuy/issues/192)) ([4c44bfa](https://github.com/intigraph/rikuy/commit/4c44bfafe1a39f12569d37aa6ab122fa3fc4a25b))
* **enroll:** reveal registration details and fingerprint only after key creation ([#198](https://github.com/intigraph/rikuy/issues/198)) ([914ae5d](https://github.com/intigraph/rikuy/commit/914ae5dc94e03020ea7d1aabb54b4b22fa0a5f11))
* **offline:** distinguish device saves from confirmed answers ([#193](https://github.com/intigraph/rikuy/issues/193)) ([91ac812](https://github.com/intigraph/rikuy/commit/91ac812cc90e116ec474e4417be3346feac4ec22))
* **offline:** keep a draft note through connection changes and failed saves ([#201](https://github.com/intigraph/rikuy/issues/201)) ([661e32b](https://github.com/intigraph/rikuy/commit/661e32bd61355082054875b975bd8a45fabeb9b5))
* **offline:** put saved questions and available actions first ([#197](https://github.com/intigraph/rikuy/issues/197)) ([86ff071](https://github.com/intigraph/rikuy/commit/86ff071abdffa073a5d3334e2e826ada61d46592))
* **today:** count a signed answer only when its type and decision are proven ([#213](https://github.com/intigraph/rikuy/issues/213)) ([38dd759](https://github.com/intigraph/rikuy/commit/38dd759228dc098078a09941cd4b3c0bba76334e))
* **today:** prioritize verified asks and disclose partial coverage ([#210](https://github.com/intigraph/rikuy/issues/210)) ([23f3530](https://github.com/intigraph/rikuy/commit/23f3530700682ce4161b0a038f169fc63a6378d5))
* **today:** refuse a signed choice whose linked work changed after signing ([#216](https://github.com/intigraph/rikuy/issues/216)) ([7fdfbcb](https://github.com/intigraph/rikuy/commit/7fdfbcbc14695ff2c654082bcf5f98a828f9cfc7))
* **today:** remove confirmed decisions from the pending asks ([#211](https://github.com/intigraph/rikuy/issues/211)) ([d75dc10](https://github.com/intigraph/rikuy/commit/d75dc1028a69db1147e168e61c71043a7d375dc5))
* **today:** say why the Watches check is off and when it was last right ([#207](https://github.com/intigraph/rikuy/issues/207)) ([d46722d](https://github.com/intigraph/rikuy/commit/d46722dba7b45bd17acafb776638cd6f429f399c))
* **today:** show linked work on the decision card before expanding details ([#195](https://github.com/intigraph/rikuy/issues/195)) ([1abaebb](https://github.com/intigraph/rikuy/commit/1abaebb0a51ea79b2791fdd54d7dd5f5c6eb6cd2))

## [0.17.3](https://github.com/intigraph/rikuy/compare/rikuy-v0.17.2...rikuy-v0.17.3) (2026-12-24)


### Bug Fixes

* **web:** serve Deck and enrollment styles beside each page ([e310c60](https://github.com/intigraph/rikuy/commit/e310c601fa18d10f1ac46446eb4c786cf96bea4e))
* **web:** serve Deck and enrollment styles beside each page ([cb7c95f](https://github.com/intigraph/rikuy/commit/cb7c95f6afede39feeb1564ecdaee096c571a39a))

## [0.17.2](https://github.com/intigraph/rikuy/compare/rikuy-v0.17.1...rikuy-v0.17.2) (2026-12-24)


### Bug Fixes

* **web:** keep phone tabs visible and separate return links ([#185](https://github.com/intigraph/rikuy/issues/185)) ([948b433](https://github.com/intigraph/rikuy/commit/948b4337d10969b074bdaa0f025310d5fe79d597))
* **web:** use plain words, local time and the shared theme on Legacy ([#187](https://github.com/intigraph/rikuy/issues/187)) ([38f34b9](https://github.com/intigraph/rikuy/commit/38f34b9408ec8a25efc8fd5ede7ed88289bd3cb0))

## [0.17.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.17.0...rikuy-v0.17.1) (2026-12-24)


### Bug Fixes

* **ci:** remove the demo port collision and an unhandled deck deadline ([#179](https://github.com/intigraph/rikuy/issues/179)) ([89a5649](https://github.com/intigraph/rikuy/commit/89a5649914fb4f72ce0f02ccbf0e084824c5ad44))
* **economics:** keep table words intact on narrow screens ([#183](https://github.com/intigraph/rikuy/issues/183)) ([2d2db00](https://github.com/intigraph/rikuy/commit/2d2db000a6f9f2eaf561918264a0d3c45bff71e3))
* **knowledge:** use the shared Brief theme and preserve the disabled preview status ([#184](https://github.com/intigraph/rikuy/issues/184)) ([e024307](https://github.com/intigraph/rikuy/commit/e024307c106774505b3eaa69aad8a6cdb0b9a3a7))

## [0.17.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.16.0...rikuy-v0.17.0) (2026-12-24)


### Features

* **today:** compact the two dated trends and name risk owners ([#176](https://github.com/intigraph/rikuy/issues/176)) ([54748fd](https://github.com/intigraph/rikuy/commit/54748fd3a9dbde25c121cb580808c0245128bdad))
* **today:** show the save, send, receipt and work of a choice as separate steps ([#175](https://github.com/intigraph/rikuy/issues/175)) ([9e0d475](https://github.com/intigraph/rikuy/commit/9e0d475868c6549dfbff8d4c81b8fa5378cdcdb6))


### Bug Fixes

* **today:** stop cutting Ask details on phones and show the reply-by time ([#178](https://github.com/intigraph/rikuy/issues/178)) ([67b5f1b](https://github.com/intigraph/rikuy/commit/67b5f1bd772f023b18bbeb4b5cba0e3a0ff6593a))

## [0.16.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.15.0...rikuy-v0.16.0) (2026-12-24)


### Features

* **theme:** add a gallery and a starter page for the shared theme ([#166](https://github.com/intigraph/rikuy/issues/166)) ([1b62019](https://github.com/intigraph/rikuy/commit/1b6201974642037647697e68d36f44262e94950e))
* **theme:** build and verify offline theme releases ([#168](https://github.com/intigraph/rikuy/issues/168)) ([a23c177](https://github.com/intigraph/rikuy/commit/a23c177376e96a0a07e2fc16745b62134e02dc03))


### Bug Fixes

* **theme:** keep sheet answers visible and the current tab distinct ([#170](https://github.com/intigraph/rikuy/issues/170)) ([3d44aff](https://github.com/intigraph/rikuy/commit/3d44affc9202129efc493f5ac40a6c96e55c687f))
* **today:** say the remaining decision count once in Needs you ([#171](https://github.com/intigraph/rikuy/issues/171)) ([746acc6](https://github.com/intigraph/rikuy/commit/746acc602a0f99023300923cbe12279070cedb0a))

## [0.15.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.14.1...rikuy-v0.15.0) (2026-12-24)


### Features

* **theme:** add a shared theme package with tokens and parts ([#167](https://github.com/intigraph/rikuy/issues/167)) ([c5cde24](https://github.com/intigraph/rikuy/commit/c5cde2449ecb6f3705dd2ca999233f7ebc3bd874))
* **today:** keep a plain choice on the phone until it is recorded ([#161](https://github.com/intigraph/rikuy/issues/161)) ([705d532](https://github.com/intigraph/rikuy/commit/705d532a468e04c9f4955b6d1a1c340a8ee207c6))
* **today:** separate a recommendation from an answer on the phone card ([#163](https://github.com/intigraph/rikuy/issues/163)) ([6a9e363](https://github.com/intigraph/rikuy/commit/6a9e36389388852a7ff2bef1d01374d71482421d))


### Bug Fixes

* **today:** read em dash choices and mark only an explicit recommendation ([#158](https://github.com/intigraph/rikuy/issues/158)) ([bffcb9c](https://github.com/intigraph/rikuy/commit/bffcb9cb3e81369157912089d1f8a01b91ed4537))
* **today:** say when a choice is only saved and show its result ([#162](https://github.com/intigraph/rikuy/issues/162)) ([ae8b62a](https://github.com/intigraph/rikuy/commit/ae8b62aef17ac8355673679c6ebad16c3d418058))
* **today:** theme the choice buttons and the confirm sheet ([#160](https://github.com/intigraph/rikuy/issues/160)) ([50ae58c](https://github.com/intigraph/rikuy/commit/50ae58c60989924aa1d2621a2299c41cea727020))

## [0.14.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.14.0...rikuy-v0.14.1) (2026-12-23)


### Bug Fixes

* **today:** compare daily samples taken 23 to 25 hours apart ([#157](https://github.com/intigraph/rikuy/issues/157)) ([716321e](https://github.com/intigraph/rikuy/commit/716321e2621f5be2bce7724a8a52c8b2fb509c9b))
* **today:** keep keyboard focus on Check again after repeated refusal ([#154](https://github.com/intigraph/rikuy/issues/154)) ([03964e0](https://github.com/intigraph/rikuy/commit/03964e0f978ab78ca2a7a32c10e48e56e5501743))

## [0.14.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.13.0...rikuy-v0.14.0) (2026-12-23)


### Features

* **brief:** mediate split graph reads on the server ([#143](https://github.com/intigraph/rikuy/issues/143)) ([90fcac1](https://github.com/intigraph/rikuy/commit/90fcac1a52ef372a9fa0dd4c3cf95cfac344caf2))


### Bug Fixes

* **today:** preserve every Ask choice on phone cards ([#145](https://github.com/intigraph/rikuy/issues/145)) ([b0702a3](https://github.com/intigraph/rikuy/commit/b0702a3f5e572e6f7755ad53f211551cd1325e7e))
* **today:** read choices recorded under a bare OPTIONS heading ([#146](https://github.com/intigraph/rikuy/issues/146)) ([59aea57](https://github.com/intigraph/rikuy/commit/59aea57b83a1298d3aaca3ef330d440e47f68ebf))

## [0.13.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.12.1...rikuy-v0.13.0) (2026-12-23)


### Features

* **board:** verify projection validity across transaction changes ([#130](https://github.com/intigraph/rikuy/issues/130)) ([dcbb28c](https://github.com/intigraph/rikuy/commit/dcbb28c4d4ff097a5fdaf6b3adcd973985c9fbab))
* **metrics:** check an exported 24-hour reader hold offline ([#136](https://github.com/intigraph/rikuy/issues/136)) ([a31972b](https://github.com/intigraph/rikuy/commit/a31972b178c6ed2ea99918833a4e937593e227a3))
* **metrics:** check recorded Today reader timings offline ([#137](https://github.com/intigraph/rikuy/issues/137)) ([efaa4f1](https://github.com/intigraph/rikuy/commit/efaa4f107b13e1f38b778a80e8a407a8e66db0f6))
* **today:** build verified execution lookups from a bounded projection ([#134](https://github.com/intigraph/rikuy/issues/134)) ([8cf2bb5](https://github.com/intigraph/rikuy/commit/8cf2bb59f862a89aac0f5d4f09efc2e8be9f88ec))
* **today:** distinguish zero, partial, stale and missing trend days on the phone ([#135](https://github.com/intigraph/rikuy/issues/135)) ([f81b217](https://github.com/intigraph/rikuy/commit/f81b217a9ba9cd13e6dbef8379313ed94777c44a))
* **today:** show designated Asks as private cards that only signing can answer ([#140](https://github.com/intigraph/rikuy/issues/140)) ([a60c81c](https://github.com/intigraph/rikuy/commit/a60c81c6f9bac2be5bef4a52e13f86690bfc98e0))


### Bug Fixes

* **brief:** exclude private decisions and references from alternate snapshots ([#141](https://github.com/intigraph/rikuy/issues/141)) ([64a850b](https://github.com/intigraph/rikuy/commit/64a850bbbbca51149e4d71a2bd2f89fe4c21dc2b))
* **curator:** guard fresh publication across a refused revision ([#139](https://github.com/intigraph/rikuy/issues/139)) ([0cdeb56](https://github.com/intigraph/rikuy/commit/0cdeb56dcd3bdfe65ad65d25f1a839e265ce5932))
* **today:** make each verified Deck link a prominent phone tap target ([#133](https://github.com/intigraph/rikuy/issues/133)) ([fedd528](https://github.com/intigraph/rikuy/commit/fedd52839559ef66d73e5d11813f9acb232b8ee7))
* **today:** show full Ask failure reasons on phones ([#132](https://github.com/intigraph/rikuy/issues/132)) ([58fe3a1](https://github.com/intigraph/rikuy/commit/58fe3a1120d01630eccbc9184ddbc79e01a20c02))

## [0.12.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.12.0...rikuy-v0.12.1) (2026-12-17)


### Bug Fixes

* **today:** replace a rejected push subscription once on opt-in (aegis-edu.2) ([#128](https://github.com/intigraph/rikuy/issues/128)) ([fc5d849](https://github.com/intigraph/rikuy/commit/fc5d849b32d862d47a68109428a478a86c93a643))

## [0.12.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.11.1...rikuy-v0.12.0) (2026-12-17)


### Features

* **today:** install the live brief separately and opt in to same-origin push (aegis-edu.2) ([#126](https://github.com/intigraph/rikuy/issues/126)) ([f8f5d1e](https://github.com/intigraph/rikuy/commit/f8f5d1e068d65393c992568066438cd8382d7d2b))

## [0.11.1](https://github.com/intigraph/rikuy/compare/rikuy-v0.11.0...rikuy-v0.11.1) (2026-12-17)


### Bug Fixes

* **today:** recover interrupted watch and held reads and defer hidden metrics ([#124](https://github.com/intigraph/rikuy/issues/124)) ([cce6f5b](https://github.com/intigraph/rikuy/commit/cce6f5b33df4118a88f6dcd7fa868d2b083e10f5))

## [0.11.0](https://github.com/intigraph/rikuy/compare/rikuy-v0.10.5...rikuy-v0.11.0) (2026-12-17)


### Features

* **today:** inspect contributing rows and return to the selected snapshot ([#118](https://github.com/intigraph/rikuy/issues/118)) ([a0c7cb7](https://github.com/intigraph/rikuy/commit/a0c7cb733d93078b9a00567b5caa6f498a80d8c8))
* **today:** inspect seven days of decision age and at-risk work ([#119](https://github.com/intigraph/rikuy/issues/119)) ([fc29f6c](https://github.com/intigraph/rikuy/commit/fc29f6cc31aa3935011a03071cac95b12ce87d1a))
* **today:** reopen the latest decision and trace verified work outcomes ([#122](https://github.com/intigraph/rikuy/issues/122)) ([2539f63](https://github.com/intigraph/rikuy/commit/2539f63985eef383b9dc67044a2ad5cc80267255))
* **today:** restore verified daily decision and risk observations ([#123](https://github.com/intigraph/rikuy/issues/123)) ([8d371d8](https://github.com/intigraph/rikuy/commit/8d371d8e1f812bdab3be068cdae717ad7080f933))
* **today:** trace responsibility in the record graph and list ([#121](https://github.com/intigraph/rikuy/issues/121)) ([153d1d1](https://github.com/intigraph/rikuy/commit/153d1d1920ca03c8c1006f80c13e33346325c7bb))


### Bug Fixes

* **today:** give deploys the full eight-second read budget ([#113](https://github.com/intigraph/rikuy/issues/113)) ([450b515](https://github.com/intigraph/rikuy/commit/450b515f74c2c0c6d8e074a39838bd5c03b661f5))
* **today:** guide readers through incomplete decision records ([#109](https://github.com/intigraph/rikuy/issues/109)) ([9a69864](https://github.com/intigraph/rikuy/commit/9a69864b3e75522c2b470e5afe6f7c394bc24fbf))
* **today:** keep the standalone choice reader unchanged ([#114](https://github.com/intigraph/rikuy/issues/114)) ([d989ebb](https://github.com/intigraph/rikuy/commit/d989ebbbf8817d0fbd00996377812151de638ac3))
* **today:** let a shed read's single retry land before its deadline ([#116](https://github.com/intigraph/rikuy/issues/116)) ([6f42978](https://github.com/intigraph/rikuy/commit/6f42978bea4d7587541715db7c9b1586e5d2399c))
* **today:** read compact predicates in record metadata ([#117](https://github.com/intigraph/rikuy/issues/117)) ([3c295f3](https://github.com/intigraph/rikuy/commit/3c295f34fcb4d91cd0f94c95b9730b5ca4c111a8))
* **today:** recheck decision evidence and prevent repeat writes after lost replies ([#111](https://github.com/intigraph/rikuy/issues/111)) ([c7e7157](https://github.com/intigraph/rikuy/commit/c7e7157ba4442d65959e7847f74599acad2ace2d))
* **today:** reuse matching board responses across snapshot retries ([#120](https://github.com/intigraph/rikuy/issues/120)) ([44221bf](https://github.com/intigraph/rikuy/commit/44221bf6349883b20953b5db74860e660a236c4f))
* **today:** share the initial Ask list and defer slot reuse on abort ([#115](https://github.com/intigraph/rikuy/issues/115)) ([78f0e95](https://github.com/intigraph/rikuy/commit/78f0e953d42871da776fa5e9345596e8e373e009))


### Performance Improvements

* **today:** read held-work titles in one batched query ([#112](https://github.com/intigraph/rikuy/issues/112)) ([89daca1](https://github.com/intigraph/rikuy/commit/89daca137bcd50a07bcf5ce27b09253c20f368ee))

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
