# M3 raw evidence (absorb / fly / float / award) — generated

> 由 `tools/rev_m3_evidence.py` 从研究参考目录生成（输入路径与 sha256 见下），可随时重放。
> 本文件是 M3 结论的审计附录：`source/`、`unpacked/`、`reverse/`、`assets/` 等原始逆向产物
> 不入库（见 `AGENTS.md` / `.gitignore`），这里只保留本次分析读到的指令/常量/场景锚点。
> 结论与取舍见 `docs/REVERSE.md §14`、`docs/decisions/ADR-0076-m3-absorb-fly-float-award-fx.md`（ADR-0076）。

## Inputs

- so: `D:\dshWork\isekai-rebirth-simulator\unpacked\lib\arm64-v8a\libil2cpp.so` sha256 `2bc7e0fdc3f59e67945dc81b2c1d8a9a6e0394c2d03e7fd111a7320fb7094519`
- script: `D:\dshWork\isekai-rebirth-simulator\reverse\script.json` sha256 `61aac8663e7a6f74cf6238b0c65a340154c7e655d88d1af75e06d3a662261c2f`
- stringliteral: `D:\dshWork\isekai-rebirth-simulator\reverse\stringliteral.json` sha256 `34ff167055b4820a7fefb24195fabe8ad9d2dd281cb9209215871830af47a3a5`
- metadata: `D:\dshWork\isekai-rebirth-simulator\unpacked\assets\bin\Data\Managed\Metadata\global-metadata.dat` sha256 `745454ec099744f1f903484dfe5a1c525e163ee919407c0743c368b01b9d0e2e`
- fieldsDoc: `D:\dshWork\isekai-rebirth-simulator\reverse\game-types.cs` sha256 `77d600e89e39502b68573404a00512cdcaea4be9464efab69440f4b7f83d494f`
- scene: `D:\dshWork\isekai-rebirth-simulator\unpacked\assets\bin\Data\level0` sha256 `6836a32488352bc3355ccab15969880f2d01c6b846f922c156e1e34482641464`
- dataDir: `D:\dshWork\isekai-rebirth-simulator\unpacked\assets\bin\Data`

## 1. Metadata usage slots / FieldRVA arrays

| slot | kind | target | initializer |
|---|---|---|---|
| 0x15fb950 | method | `Method$UnityEngine.GameObject.GetComponent<RectTransform>()` |  |
| 0x15fc788 | method | `Method$UnityEngine.GameObject.GetComponent<ExperienceBezierObj>()` |  |
| 0x15fc798 | method | `Method$UnityEngine.GameObject.GetComponent<AwardExpBezierObj>()` |  |
| 0x15fc780 | type | `SoulStrengthenController.<absorb_anim>d__57_TypeInfo` |  |
| 0x15fc790 | type | `SoulStrengthenController.<>c__DisplayClass62_0_TypeInfo` |  |
| 0x15fbab0 | type | `UnityEngine.Vector3_TypeInfo` |  |
| 0x15fc0e8 | type | `float[]_TypeInfo` |  |
| 0x15fc7e0 | type | `UnityEngine.Transform[]_TypeInfo` |  |
| 0x15fc7e8 | field | `Field$<PrivateImplementationDetails>.11A4185C3BF431006DA3C9E315218A72878AAD3AF3101504FA682290380F6B98` | floats=[1.1929193, 0.4666509, 0.314725] |
| 0x15fc7f0 | field | `Field$<PrivateImplementationDetails>.E68BC1B9673B78D720030A374702C9239646A0ECDCEB7395C0AAE3EAAB20C9BE` | floats=[8.8307095, 3.7198489, 0.9665705] |
| 0x15fc7f8 | field | `Field$<PrivateImplementationDetails>.F354B2CE1C7718546731860C0F20E321E43F76500492D642B5605801D8E929C6` | floats=[0.1633822, 0.373456, 0.1079035] |
| 0x15fc800 | string | `3` |  |
| 0x15fc808 | string | `2` |  |
| 0x15fc810 | string | `1` |  |
| 0x15fc7a0 | method | `Method$SoulStrengthenController.<>c__DisplayClass62_0.<spawn_award>b__0()` |  |
| 0x15fc7a8 | method | `Method$System.Collections.Generic.Queue<int>.Enqueue()` |  |
| 0x15fc7b0 | string | ` left=` |  |
| 0x15fc7b8 | string | `SOUL_AWARD_COLLECT exp=` |  |

## 2. Scene anchors (`level0`, root `SoulStrengthenPage`)

- canvas: 1080×1920 (CanvasScaler)

| object | path | active | center (page) | size | css (left%, top%) | components |
|---|---|---|---|---|---|---|
| FlyStart | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Title/UnusedExperience/FlyStart` | yes | (0, 703.5) | 15×15 | (50.00%, 13.36%) |  |
| FlyEnd | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/ProgressBarAndText/ProgressBar/FlyEnd` | yes | (0, -526.5) | 15×15 | (50.00%, 77.42%) |  |
| AbsorbPoint | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/AbsorbPoint` | yes | (12, -361.5) | 861×337.5 | (51.11%, 68.83%) |  |
| AbsorbTemplate | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/AbsorbPoint/AbsorbTemplate` | no | (12, -361.5) | 861×337.5 | (51.11%, 68.83%) |  |
| 1 | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/AbsorbPoint/AbsorbTemplate/1` | yes | (28.5, -361.5) | 861×337.5 | (52.64%, 68.83%) | Image(absorb, alpha=0.0) |
| 2 | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/AbsorbPoint/AbsorbTemplate/2` | yes | (25.5, -361.5) | 861×337.5 | (52.36%, 68.83%) | Image(absorb, alpha=0.0) |
| 3 | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/AbsorbPoint/AbsorbTemplate/3` | yes | (27, -312) | 861×337.5 | (52.50%, 66.25%) | Image(absorb, alpha=0.0) |
| PowerButton | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/PowerButton` | yes | (-390, 129) | 252×252 | (13.89%, 43.28%) | Image(Power, alpha=1.0), Button |
| WisdomButton | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/WisdomButton` | yes | (-187.5, 414) | 252×252 | (32.64%, 28.44%) | Image(Wisdom, alpha=1.0), Button |
| PhysiqueButton | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/PhysiqueButton` | yes | (187.5, 384) | 252×252 | (67.36%, 30.00%) | Image(Physique, alpha=1.0), Button |
| FamilyButton | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/BodyAndAttribute/FamilyButton` | yes | (390, 99) | 252×252 | (86.11%, 44.84%) | Image(Family, alpha=1.0), Button |
| ResetExperience | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/UnderButton/ResetExperience` | yes | (255, -795) | 469.5×147 | (73.61%, 91.41%) | Image(UndateExpUi_2, alpha=1.0), Button |
| UpgradeExpBtn | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/UnderButton/UpgradeExpBtn` | yes | (-255, -795) | 469.5×147 | (26.39%, 91.41%) | Image(UndateExpUi_1, alpha=1.0), ButtonLongPress |
| Award | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award` | yes | (0, 0) | 1080×1920 | (50.00%, 50.00%) |  |
| StartPositionLift | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/StartPositionLift` | yes | (-982.5, -75) | 15×15 | (-40.97%, 53.91%) |  |
| StartPositionRight | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/StartPositionRight` | yes | (997.5, -75) | 15×15 | (142.36%, 53.91%) |  |
| EndPositionLift | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/EndPositionLift` | yes | (-832.5, -420) | 15×15 | (-27.08%, 71.88%) |  |
| EndPositionRight | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/EndPositionRight` | yes | (832.5, -420) | 15×15 | (127.08%, 71.88%) |  |
| CurvePosition | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/CurvePosition` | yes | (0, 0) | 15×15 | (50.00%, 50.00%) |  |
| AwardWhite | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/AwardWhite` | no | (0, 0) | 252×252 | (50.00%, 50.00%) | Image(none, alpha=0.0), Button, AwardExpBezierObj |
| AwardGold | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/Award/AwardGold` | no | (0, 0) | 252×252 | (50.00%, 50.00%) | Image(none, alpha=0.0), Button, AwardExpBezierObj |
| FlyCurve | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/FlyCurve` | yes | (0, 0) | 15×15 | (50.00%, 50.00%) |  |
| FlyTemplate | `Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage/FlyTemplate` | no | (0, 0) | 150×150 | (50.00%, 50.00%) | Image(exp_ball, alpha=1.0), ExperienceBezierObj, ExpBallTrail |

## 3. Raw disassembly (a64dis)

### piecewise — `piecewise` (limit=24, offset=0x0)

> 0xA96D00..0xA96D5C；两段夹紧线性，无 BL 调用点

```text
====================================================================================================
SoulStrengthenController$$piecewise
  VA=0xa96d00  offset=0xa92d00
  float SoulStrengthenController__piecewise (float t, float a, float b, float c, const MethodInfo* method);
  00a96d00  fmov     s4, #0.50000000
  00a96d04  fcmp     s0, s4
  00a96d08  b.pl     #0xa96d2c
  00a96d0c  fadd     s0, s0, s0
  00a96d10  fmov     s3, #1.00000000
  00a96d14  fmov     s4, wzr
  00a96d18  fmin     s3, s0, s3
  00a96d1c  fcmp     s0, #0.0
  00a96d20  fcsel    s0, s3, s4, pl
  00a96d24  fsub     s3, s2, s1
  00a96d28  b        #0xa96d54        ; -> SoulStrengthenController$$piecewise
  00a96d2c  fmov     s1, #-0.50000000
  00a96d30  fadd     s0, s0, s1
  00a96d34  fmov     s4, #1.00000000
  00a96d38  fadd     s0, s0, s0
  00a96d3c  fmov     s5, wzr
  00a96d40  fmin     s1, s0, s4
  00a96d44  fcmp     s0, #0.0
  00a96d48  fcsel    s0, s1, s5, pl
  00a96d4c  fsub     s3, s3, s2
  00a96d50  mov      v1.16b, v2.16b
  00a96d54  fmul     s0, s3, s0
  00a96d58  fadd     s0, s0, s1
  00a96d5c  ret
```

### play_absorb.entry — `SoulStrengthenController$$play_absorb` (limit=45, offset=0x0)

> 0xA96AE0..0xA96B80；AbsorbPoint/AbsorbTemplate 空值返回

```text
====================================================================================================
SoulStrengthenController$$play_absorb
  VA=0xa96ae0  offset=0xa92ae0
  void SoulStrengthenController__play_absorb (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a96ae0  str      x30, [sp, #-0x30]!
  00a96ae4  stp      x22, x21, [sp, #0x10]
  00a96ae8  stp      x20, x19, [sp, #0x20]
  00a96aec  adrp     x20, #0x16d2000
  00a96af0  adrp     x22, #0x15fb000
  00a96af4  ldrb     w8, [x20, #0xe4b]
  00a96af8  ldr      x22, [x22, #0x318]
  00a96afc  mov      x19, x0
  00a96b00  tbnz     w8, #0, #0xa96b24
  00a96b04  adrp     x0, #0x15fb000
  00a96b08  ldr      x0, [x0, #0xd70]
  00a96b0c  bl       #0x9954b0
  00a96b10  adrp     x0, #0x15fb000
  00a96b14  ldr      x0, [x0, #0x318]
  00a96b18  bl       #0x9954b0
  00a96b1c  mov      w8, #1
  00a96b20  strb     w8, [x20, #0xe4b]
  00a96b24  ldr      x0, [x22]
  00a96b28  ldr      x20, [x19, #0xf0]
  00a96b2c  ldr      w8, [x0, #0xe0]
  00a96b30  cbnz     w8, #0xa96b38
  00a96b34  bl       #0x9955dc
  00a96b38  mov      x0, x20
  00a96b3c  mov      x1, xzr
  00a96b40  mov      x2, xzr
  00a96b44  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96b48  tbnz     w0, #0, #0xa96b74
  00a96b4c  ldr      x0, [x22]
  00a96b50  ldr      x20, [x19, #0xf8]
  00a96b54  ldr      w8, [x0, #0xe0]
  00a96b58  cbnz     w8, #0xa96b60
  00a96b5c  bl       #0x9955dc
  00a96b60  mov      x0, x20
  00a96b64  mov      x1, xzr
  00a96b68  mov      x2, xzr
  00a96b6c  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96b70  tbz      w0, #0, #0xa96b84
  00a96b74  ldp      x20, x19, [sp, #0x20]
  00a96b78  ldp      x22, x21, [sp, #0x10]
  00a96b7c  ldr      x30, [sp], #0x30
  00a96b80  ret
```

### play_absorb.tail — `SoulStrengthenController$$play_absorb` (limit=51, offset=0xa4)

> 0xA96B84..0xA96C4C；Destroy 旧 fx、Instantiate 到 AbsorbPoint、StartCoroutine(absorb_anim)

```text
====================================================================================================
SoulStrengthenController$$play_absorb
  VA=0xa96b84  offset=0xa92b84
  void SoulStrengthenController__play_absorb (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a96b84  ldr      x0, [x22]
  00a96b88  ldr      x21, [x19, #0x148]
  00a96b8c  ldr      w8, [x0, #0xe0]
  00a96b90  cbnz     w8, #0xa96b98
  00a96b94  bl       #0x9955dc
  00a96b98  mov      x0, x21
  00a96b9c  mov      x1, xzr
  00a96ba0  mov      x2, xzr
  00a96ba4  add      x20, x19, #0x148
  00a96ba8  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a96bac  tbz      w0, #0, #0xa96bd0
  00a96bb0  ldr      x0, [x22]
  00a96bb4  ldr      x21, [x20]
  00a96bb8  ldr      w8, [x0, #0xe0]
  00a96bbc  cbnz     w8, #0xa96bc4
  00a96bc0  bl       #0x9955dc
  00a96bc4  mov      x0, x21
  00a96bc8  mov      x1, xzr
  00a96bcc  bl       #0x13362dc        ; -> UnityEngine.Object$$Destroy
  00a96bd0  ldr      x0, [x22]
  00a96bd4  ldp      x21, x22, [x19, #0xf0]
  00a96bd8  ldr      w8, [x0, #0xe0]
  00a96bdc  cbnz     w8, #0xa96be4
  00a96be0  bl       #0x9955dc
  00a96be4  adrp     x8, #0x15fb000
  00a96be8  ldr      x8, [x8, #0xd70]
  00a96bec  mov      x0, x22
  00a96bf0  mov      x1, x21
  00a96bf4  mov      w2, wzr
  00a96bf8  ldr      x3, [x8]
  00a96bfc  bl       #0xbc3bc0        ; -> UnityEngine.Object$$Instantiate<object>
  00a96c00  mov      x1, x0
  00a96c04  str      x0, [x20]
  00a96c08  mov      x0, x20
  00a96c0c  bl       #0x99545c
  00a96c10  ldr      x0, [x20]
  00a96c14  cbz      x0, #0xa96c4c
  00a96c18  mov      w1, #1
  00a96c1c  mov      x2, xzr
  00a96c20  bl       #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a96c24  ldr      x1, [x19, #0x148]
  00a96c28  mov      x0, x19
  00a96c2c  bl       #0xa96c50        ; -> SoulStrengthenController$$absorb_anim
  00a96c30  mov      x1, x0
  00a96c34  mov      x0, x19
  00a96c38  ldp      x20, x19, [sp, #0x20]
  00a96c3c  ldp      x22, x21, [sp, #0x10]
  00a96c40  mov      x2, xzr
  00a96c44  ldr      x30, [sp], #0x30
  00a96c48  b        #0x1333968        ; -> UnityEngine.MonoBehaviour$$StartCoroutine
  00a96c4c  bl       #0x995700
```

### absorb_anim.MoveNext — `absorb_anim>d__57$$MoveNext` (limit=420, offset=0x0)

> 0xA9815C..0xA987A8；channels/scale*/alpha0/4.0s/销毁

```text
====================================================================================================
SoulStrengthenController.<absorb_anim>d__57$$MoveNext
  VA=0xa9815c  offset=0xa9415c
  bool SoulStrengthenController__absorb_anim_d__57__MoveNext (SoulStrengthenController__absorb_anim_d__57_o* __this, const MethodInfo* method);
  00a9815c  stp      d15, d14, [sp, #-0x90]!
  00a98160  stp      d13, d12, [sp, #0x10]
  00a98164  stp      d11, d10, [sp, #0x20]
  00a98168  stp      d9, d8, [sp, #0x30]
  00a9816c  str      x30, [sp, #0x40]
  00a98170  stp      x26, x25, [sp, #0x50]
  00a98174  stp      x24, x23, [sp, #0x60]
  00a98178  stp      x22, x21, [sp, #0x70]
  00a9817c  stp      x20, x19, [sp, #0x80]
  00a98180  adrp     x20, #0x16d2000
  00a98184  ldrb     w8, [x20, #0xe5b]
  00a98188  mov      x19, x0
  00a9818c  tbnz     w8, #0, #0xa98210
  00a98190  adrp     x0, #0x15fb000
  00a98194  ldr      x0, [x0, #0xc68]
  00a98198  bl       #0x9954b0
  00a9819c  adrp     x0, #0x15fb000
  00a981a0  ldr      x0, [x0, #0x318]
  00a981a4  bl       #0x9954b0
  00a981a8  adrp     x0, #0x15fc000
  00a981ac  ldr      x0, [x0, #0xe8]
  00a981b0  bl       #0x9954b0
  00a981b4  adrp     x0, #0x15fc000
  00a981b8  ldr      x0, [x0, #0x7e0]
  00a981bc  bl       #0x9954b0
  00a981c0  adrp     x0, #0x15fc000
  00a981c4  ldr      x0, [x0, #0x7e8]
  00a981c8  bl       #0x9954b0
  00a981cc  adrp     x0, #0x15fc000
  00a981d0  ldr      x0, [x0, #0x7f0]
  00a981d4  bl       #0x9954b0
  00a981d8  adrp     x0, #0x15fc000
  00a981dc  ldr      x0, [x0, #0x7f8]
  00a981e0  bl       #0x9954b0
  00a981e4  adrp     x0, #0x15fc000
  00a981e8  ldr      x0, [x0, #0x800]
  00a981ec  bl       #0x9954b0
  00a981f0  adrp     x0, #0x15fc000
  00a981f4  ldr      x0, [x0, #0x808]
  00a981f8  bl       #0x9954b0
  00a981fc  adrp     x0, #0x15fc000
  00a98200  ldr      x0, [x0, #0x810]
  00a98204  bl       #0x9954b0
  00a98208  mov      w8, #1
  00a9820c  strb     w8, [x20, #0xe5b]
  00a98210  ldr      w8, [x19, #0x10]
  00a98214  cmp      w8, #1
  00a98218  b.eq     #0xa98474
  00a9821c  cbnz     w8, #0xa98780
  00a98220  mov      w8, #-1
  00a98224  str      w8, [x19, #0x10]
  00a98228  adrp     x8, #0x15fc000
  00a9822c  ldr      x8, [x8, #0x7e0]
  00a98230  mov      w1, #3
  00a98234  ldr      x0, [x8]
  00a98238  bl       #0x995554
  00a9823c  ldr      x8, [x19, #0x20]
  00a98240  cbz      x8, #0xa986f8
  00a98244  mov      x20, x0
  00a98248  mov      x0, x8
  00a9824c  mov      x1, xzr
  00a98250  bl       #0x13329b8        ; -> UnityEngine.GameObject$$get_transform
  00a98254  cbz      x0, #0xa986f8
  00a98258  adrp     x8, #0x15fc000
  00a9825c  ldr      x8, [x8, #0x810]
  00a98260  mov      x2, xzr
  00a98264  ldr      x1, [x8]
  00a98268  bl       #0x133ab04        ; -> UnityEngine.Transform$$Find
  00a9826c  cbz      x20, #0xa986f8
  00a98270  mov      x21, x0
  00a98274  cbz      x0, #0xa9828c
  00a98278  ldr      x8, [x20]
  00a9827c  mov      x0, x21
  00a98280  ldr      x1, [x8, #0x40]
  00a98284  bl       #0x9955e0
  00a98288  cbz      x0, #0xa987b0
  00a9828c  ldr      w8, [x20, #0x18]
  00a98290  cbz      w8, #0xa987ac
  00a98294  mov      x0, x20
  00a98298  str      x21, [x0, #0x20]!
  00a9829c  mov      x1, x21
  00a982a0  bl       #0x99545c
  00a982a4  ldr      x0, [x19, #0x20]
  00a982a8  cbz      x0, #0xa986f8
  00a982ac  mov      x1, xzr
  00a982b0  bl       #0x13329b8        ; -> UnityEngine.GameObject$$get_transform
  00a982b4  cbz      x0, #0xa986f8
  00a982b8  adrp     x8, #0x15fc000
  00a982bc  ldr      x8, [x8, #0x808]
  00a982c0  mov      x2, xzr
  00a982c4  ldr      x1, [x8]
  00a982c8  bl       #0x133ab04        ; -> UnityEngine.Transform$$Find
  00a982cc  mov      x21, x0
  00a982d0  cbz      x0, #0xa982e8
  00a982d4  ldr      x8, [x20]
  00a982d8  mov      x0, x21
  00a982dc  ldr      x1, [x8, #0x40]
  00a982e0  bl       #0x9955e0
  00a982e4  cbz      x0, #0xa987b0
  00a982e8  ldr      w8, [x20, #0x18]
  00a982ec  cmp      w8, #1
  00a982f0  b.ls     #0xa987ac
  00a982f4  mov      x0, x20
  00a982f8  str      x21, [x0, #0x28]!
  00a982fc  mov      x1, x21
  00a98300  bl       #0x99545c
  00a98304  ldr      x0, [x19, #0x20]
  00a98308  cbz      x0, #0xa986f8
  00a9830c  mov      x1, xzr
  00a98310  bl       #0x13329b8        ; -> UnityEngine.GameObject$$get_transform
  00a98314  cbz      x0, #0xa986f8
  00a98318  adrp     x8, #0x15fc000
  00a9831c  ldr      x8, [x8, #0x800]
  00a98320  mov      x2, xzr
  00a98324  ldr      x1, [x8]
  00a98328  bl       #0x133ab04        ; -> UnityEngine.Transform$$Find
  00a9832c  mov      x21, x0
  00a98330  cbz      x0, #0xa98348
  00a98334  ldr      x8, [x20]
  00a98338  mov      x0, x21
  00a9833c  ldr      x1, [x8, #0x40]
  00a98340  bl       #0x9955e0
  00a98344  cbz      x0, #0xa987b0
  00a98348  ldr      w8, [x20, #0x18]
  00a9834c  cmp      w8, #2
  00a98350  b.ls     #0xa987ac
  00a98354  mov      x0, x20
  00a98358  str      x21, [x0, #0x30]!
  00a9835c  mov      x1, x21
  00a98360  bl       #0x99545c
  00a98364  mov      x0, x19
  00a98368  str      x20, [x0, #0x30]!
  00a9836c  mov      x1, x20
  00a98370  bl       #0x99545c
  00a98374  adrp     x21, #0x15fc000
  00a98378  ldr      x21, [x21, #0xe8]
  00a9837c  mov      w1, #3
  00a98380  ldr      x0, [x21]
  00a98384  bl       #0x995554
  00a98388  adrp     x8, #0x15fc000
  00a9838c  ldr      x8, [x8, #0x7f0]
  00a98390  mov      x2, xzr
  00a98394  mov      x20, x0
  00a98398  ldr      x1, [x8]
  00a9839c  bl       #0x113d1c4        ; -> System.Runtime.CompilerServices.RuntimeHelpers$$InitializeArray
  00a983a0  mov      x0, x19
  00a983a4  str      x20, [x0, #0x38]!
  00a983a8  mov      x1, x20
  00a983ac  bl       #0x99545c
  00a983b0  ldr      x0, [x21]
  00a983b4  mov      w1, #3
  00a983b8  bl       #0x995554
  00a983bc  adrp     x8, #0x15fc000
  00a983c0  ldr      x8, [x8, #0x7e8]
  00a983c4  mov      x2, xzr
  00a983c8  mov      x20, x0
  00a983cc  ldr      x1, [x8]
  00a983d0  bl       #0x113d1c4        ; -> System.Runtime.CompilerServices.RuntimeHelpers$$InitializeArray
  00a983d4  mov      x0, x19
  00a983d8  str      x20, [x0, #0x40]!
  00a983dc  mov      x1, x20
  00a983e0  bl       #0x99545c
  00a983e4  ldr      x0, [x21]
  00a983e8  mov      w1, #3
  00a983ec  bl       #0x995554
  00a983f0  adrp     x8, #0x15fc000
  00a983f4  ldr      x8, [x8, #0x7f8]
  00a983f8  mov      x2, xzr
  00a983fc  mov      x20, x0
  00a98400  ldr      x1, [x8]
  00a98404  bl       #0x113d1c4        ; -> System.Runtime.CompilerServices.RuntimeHelpers$$InitializeArray
  00a98408  mov      x0, x19
  00a9840c  str      x20, [x0, #0x48]!
  00a98410  mov      x1, x20
  00a98414  bl       #0x99545c
  00a98418  ldr      x0, [x21]
  00a9841c  mov      w1, #3
  00a98420  bl       #0x995554
  00a98424  cbz      x0, #0xa986f8
  00a98428  ldr      w8, [x0, #0x18]
  00a9842c  mov      x1, x0
  00a98430  cmp      w8, #1
  00a98434  b.ls     #0xa987ac
  00a98438  mov      w9, #0xc0c1
  00a9843c  movk     w9, #0x3e40, lsl #16
  00a98440  cmp      w8, #2
  00a98444  str      w9, [x1, #0x24]
  00a98448  b.eq     #0xa987ac
  00a9844c  mov      w8, #0xd0d1
  00a98450  movk     w8, #0x3d50, lsl #16
  00a98454  mov      x20, x19
  00a98458  str      w8, [x1, #0x28]
  00a9845c  str      x1, [x20, #0x50]!
  00a98460  mov      x0, x20
  00a98464  bl       #0x99545c
  00a98468  fmov     s8, wzr
  00a9846c  str      wzr, [x20, #8]
  00a98470  b        #0xa98490        ; -> SoulStrengthenController.<absorb_anim>d__57$$MoveNext
  00a98474  ldr      s8, [x19, #0x58]
  00a98478  ldr      x22, [x19, #0x28]
  00a9847c  fmov     s0, #4.00000000
  00a98480  mov      w8, #-1
  00a98484  fcmp     s8, s0
  00a98488  str      w8, [x19, #0x10]
  00a9848c  b.pl     #0xa98718
  00a98490  mov      x0, xzr
  00a98494  bl       #0x13377bc        ; -> UnityEngine.Time$$get_unscaledDeltaTime
  00a98498  fadd     s0, s8, s0
  00a9849c  fmov     s1, #0.25000000
  00a984a0  ldr      x8, [x19, #0x30]
  00a984a4  fmov     s2, #1.00000000
  00a984a8  str      s0, [x19, #0x58]
  00a984ac  fmul     s0, s0, s1
  00a984b0  fmin     s1, s0, s2
  00a984b4  fcmp     s0, #0.0
  00a984b8  fmov     s0, wzr
  00a984bc  fcsel    s9, s1, s0, pl
  00a984c0  cbz      x8, #0xa986f8
  00a984c4  fmov     s1, #-0.50000000
  00a984c8  fadd     s2, s9, s9
  00a984cc  adrp     x23, #0x15fb000
  00a984d0  adrp     x20, #0x15fb000
  00a984d4  fadd     s1, s9, s1
  00a984d8  fmov     s4, #1.00000000
  00a984dc  adrp     x26, #0x15fb000
  00a984e0  ldr      x23, [x23, #0x318]
  00a984e4  ldr      x20, [x20, #0xab0]
  00a984e8  fmin     s3, s2, s4
  00a984ec  fcmp     s2, #0.0
  00a984f0  fadd     s1, s1, s1
  00a984f4  ldr      x26, [x26, #0xc68]
  00a984f8  fcsel    s11, s3, s0, pl
  00a984fc  fmin     s2, s1, s4
  00a98500  fcmp     s1, #0.0
  00a98504  fcsel    s8, s2, s0, pl
  00a98508  fsub     s0, s4, s2
  00a9850c  mov      x22, xzr
  00a98510  fmov     s10, #0.50000000
  00a98514  adrp     x24, #0x16d2000
  00a98518  mov      w25, #1
  00a9851c  fcsel    s13, s0, s4, pl
  00a98520  ldr      w9, [x8, #0x18]
  00a98524  cmp      x22, w9, sxtw
  00a98528  b.ge     #0xa986fc
  00a9852c  cmp      x22, x9
  00a98530  b.hs     #0xa987ac
  00a98534  ldr      x0, [x23]
  00a98538  add      x8, x8, x22, lsl #3
  00a9853c  ldr      x21, [x8, #0x20]
  00a98540  ldr      w9, [x0, #0xe0]
  00a98544  cbnz     w9, #0xa9854c
  00a98548  bl       #0x9955dc
  00a9854c  mov      x0, x21
  00a98550  mov      x1, xzr
  00a98554  mov      x2, xzr
  00a98558  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a9855c  tbnz     w0, #0, #0xa986ec
  00a98560  ldr      x8, [x19, #0x38]
  00a98564  cbz      x8, #0xa986f8
  00a98568  ldr      w9, [x8, #0x18]
  00a9856c  cmp      x22, x9
  00a98570  b.hs     #0xa987ac
  00a98574  ldr      x9, [x19, #0x40]
  00a98578  cbz      x9, #0xa986f8
  00a9857c  ldr      w10, [x9, #0x18]
  00a98580  cmp      x22, x10
  00a98584  b.hs     #0xa987ac
  00a98588  ldr      x10, [x19, #0x48]
  00a9858c  cbz      x10, #0xa986f8
  00a98590  ldr      w11, [x10, #0x18]
  00a98594  cmp      x22, x11
  00a98598  b.hs     #0xa987ac
  00a9859c  add      x9, x9, x22, lsl #2
  00a985a0  ldr      s14, [x9, #0x20]
  00a985a4  fcmp     s9, s10
  00a985a8  b.pl     #0xa985c4
  00a985ac  add      x8, x8, x22, lsl #2
  00a985b0  ldr      s0, [x8, #0x20]
  00a985b4  mov      v12.16b, v11.16b
  00a985b8  fsub     s15, s14, s0
  00a985bc  mov      v14.16b, v0.16b
  00a985c0  b        #0xa985d4
  00a985c4  add      x8, x10, x22, lsl #2
  00a985c8  ldr      s0, [x8, #0x20]
  00a985cc  mov      v12.16b, v8.16b
  00a985d0  fsub     s15, s0, s14
  00a985d4  ldr      x8, [x19, #0x30]
  00a985d8  cbz      x8, #0xa986f8
  00a985dc  ldr      w9, [x8, #0x18]
  00a985e0  cmp      x22, x9
  00a985e4  b.hs     #0xa987ac
  00a985e8  add      x8, x8, x22, lsl #3
  00a985ec  ldrb     w9, [x24, #0xdfe]
  00a985f0  ldr      x21, [x8, #0x20]
  00a985f4  cbnz     w9, #0xa98604
  00a985f8  mov      x0, x20
  00a985fc  bl       #0x9954b0
  00a98600  strb     w25, [x24, #0xdfe]
  00a98604  cbz      x21, #0xa986f8
  00a98608  ldr      x8, [x20]
  00a9860c  fmul     s0, s12, s15
  00a98610  fadd     s0, s14, s0
  00a98614  mov      x0, x21
  00a98618  ldr      x8, [x8, #0xb8]
  00a9861c  mov      x1, xzr
  00a98620  ldp      s3, s1, [x8, #0x10]
  00a98624  ldr      s4, [x8, #0xc]
  00a98628  fmul     s2, s0, s1
  00a9862c  fmul     s1, s0, s3
  00a98630  fmul     s0, s0, s4
  00a98634  bl       #0x133a1a4        ; -> UnityEngine.Transform$$set_localScale
  00a98638  ldr      x8, [x19, #0x30]
  00a9863c  cbz      x8, #0xa986f8
  00a98640  ldr      w9, [x8, #0x18]
  00a98644  cmp      x22, x9
  00a98648  b.hs     #0xa987ac
  00a9864c  add      x8, x8, x22, lsl #3
  00a98650  ldr      x0, [x8, #0x20]
  00a98654  cbz      x0, #0xa986f8
  00a98658  ldr      x1, [x26]
  00a9865c  bl       #0xba1ff4        ; -> UnityEngine.Component$$GetComponent<object>
  00a98660  ldr      x8, [x23]
  00a98664  mov      x21, x0
  00a98668  ldr      w9, [x8, #0xe0]
  00a9866c  cbnz     w9, #0xa98678
  00a98670  mov      x0, x8
  00a98674  bl       #0x9955dc
  00a98678  mov      x0, x21
  00a9867c  mov      x1, xzr
  00a98680  mov      x2, xzr
  00a98684  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a98688  tbz      w0, #0, #0xa986ec
  00a9868c  cbz      x21, #0xa986f8
  00a98690  ldr      x8, [x21]
  00a98694  mov      x0, x21
  00a98698  ldr      x9, [x8, #0x298]
  00a9869c  ldr      x1, [x8, #0x2a0]
  00a986a0  blr      x9
  00a986a4  ldr      x8, [x19, #0x50]
  00a986a8  cbz      x8, #0xa986f8
  00a986ac  ldr      w9, [x8, #0x18]
  00a986b0  cmp      x22, x9
  00a986b4  b.hs     #0xa987ac
  00a986b8  add      x8, x8, x22, lsl #2
  00a986bc  ldr      x9, [x21]
  00a986c0  ldr      s3, [x8, #0x20]
  00a986c4  fmov     s4, #1.00000000
  00a986c8  fcmp     s9, s10
  00a986cc  ldr      x8, [x9, #0x2a8]
  00a986d0  ldr      x1, [x9, #0x2b0]
  00a986d4  fsub     s4, s4, s3
  00a986d8  fmul     s4, s11, s4
  00a986dc  fadd     s3, s3, s4
  00a986e0  fcsel    s3, s3, s13, mi
  00a986e4  mov      x0, x21
  00a986e8  blr      x8
  00a986ec  ldr      x8, [x19, #0x30]
  00a986f0  add      x22, x22, #1
  00a986f4  cbnz     x8, #0xa98520
  00a986f8  bl       #0x995700
  00a986fc  str      xzr, [x19, #0x18]!
  00a98700  mov      x0, x19
  00a98704  mov      x1, xzr
  00a98708  bl       #0x99545c
  00a9870c  mov      w0, #1
  00a98710  stur     w0, [x19, #-8]
  00a98714  b        #0xa98784
  00a98718  cbz      x22, #0xa986f8
  00a9871c  adrp     x23, #0x15fb000
  00a98720  ldr      x23, [x23, #0x318]
  00a98724  ldr      x20, [x22, #0x148]
  00a98728  ldr      x21, [x19, #0x20]
  00a9872c  ldr      x0, [x23]
  00a98730  ldr      w8, [x0, #0xe0]
  00a98734  cbnz     w8, #0xa9873c
  00a98738  bl       #0x9955dc
  00a9873c  mov      x0, x20
  00a98740  mov      x1, x21
  00a98744  mov      x2, xzr
  00a98748  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a9874c  tbz      w0, #0, #0xa98760
  00a98750  add      x0, x22, #0x148
  00a98754  mov      x1, xzr
  00a98758  str      xzr, [x0]
  00a9875c  bl       #0x99545c
  00a98760  ldr      x0, [x23]
  00a98764  ldr      x19, [x19, #0x20]
  00a98768  ldr      w8, [x0, #0xe0]
  00a9876c  cbnz     w8, #0xa98774
  00a98770  bl       #0x9955dc
  00a98774  mov      x0, x19
  00a98778  mov      x1, xzr
  00a9877c  bl       #0x13362dc        ; -> UnityEngine.Object$$Destroy
  00a98780  mov      w0, wzr
  00a98784  ldp      x20, x19, [sp, #0x80]
  00a98788  ldp      x22, x21, [sp, #0x70]
  00a9878c  ldp      x24, x23, [sp, #0x60]
  00a98790  ldp      x26, x25, [sp, #0x50]
  00a98794  ldr      x30, [sp, #0x40]
  00a98798  ldp      d9, d8, [sp, #0x30]
  00a9879c  ldp      d11, d10, [sp, #0x20]
  00a987a0  ldp      d13, d12, [sp, #0x10]
  00a987a4  ldp      d15, d14, [sp], #0x90
  00a987a8  ret
```

### play_fly.part1 — `SoulStrengthenController$$play_fly` (limit=65, offset=0x0)

> 0xA96D60..0xA96E60；FlyTemplate/FlyStart/FlyEnd 空值检查

```text
====================================================================================================
SoulStrengthenController$$play_fly
  VA=0xa96d60  offset=0xa92d60
  void SoulStrengthenController__play_fly (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a96d60  sub      sp, sp, #0x70
  00a96d64  stp      d15, d14, [sp, #0x10]
  00a96d68  stp      d13, d12, [sp, #0x20]
  00a96d6c  stp      d11, d10, [sp, #0x30]
  00a96d70  stp      d9, d8, [sp, #0x40]
  00a96d74  stp      x30, x21, [sp, #0x50]
  00a96d78  stp      x20, x19, [sp, #0x60]
  00a96d7c  adrp     x20, #0x16d2000
  00a96d80  adrp     x21, #0x15fb000
  00a96d84  ldrb     w8, [x20, #0xe4d]
  00a96d88  ldr      x21, [x21, #0x318]
  00a96d8c  mov      x19, x0
  00a96d90  tbnz     w8, #0, #0xa96dcc
  00a96d94  adrp     x0, #0x15fc000
  00a96d98  ldr      x0, [x0, #0x788]
  00a96d9c  bl       #0x9954b0
  00a96da0  adrp     x0, #0x15fb000
  00a96da4  ldr      x0, [x0, #0x950]
  00a96da8  bl       #0x9954b0
  00a96dac  adrp     x0, #0x15fb000
  00a96db0  ldr      x0, [x0, #0xd70]
  00a96db4  bl       #0x9954b0
  00a96db8  adrp     x0, #0x15fb000
  00a96dbc  ldr      x0, [x0, #0x318]
  00a96dc0  bl       #0x9954b0
  00a96dc4  mov      w8, #1
  00a96dc8  strb     w8, [x20, #0xe4d]
  00a96dcc  ldr      x0, [x21]
  00a96dd0  ldr      x20, [x19, #0x100]
  00a96dd4  ldr      w8, [x0, #0xe0]
  00a96dd8  cbnz     w8, #0xa96de0
  00a96ddc  bl       #0x9955dc
  00a96de0  mov      x0, x20
  00a96de4  mov      x1, xzr
  00a96de8  mov      x2, xzr
  00a96dec  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96df0  tbnz     w0, #0, #0xa96e44
  00a96df4  ldr      x0, [x21]
  00a96df8  ldr      x20, [x19, #0x108]
  00a96dfc  ldr      w8, [x0, #0xe0]
  00a96e00  cbnz     w8, #0xa96e08
  00a96e04  bl       #0x9955dc
  00a96e08  mov      x0, x20
  00a96e0c  mov      x1, xzr
  00a96e10  mov      x2, xzr
  00a96e14  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96e18  tbnz     w0, #0, #0xa96e44
  00a96e1c  ldr      x0, [x21]
  00a96e20  ldr      x20, [x19, #0x110]
  00a96e24  ldr      w8, [x0, #0xe0]
  00a96e28  cbnz     w8, #0xa96e30
  00a96e2c  bl       #0x9955dc
  00a96e30  mov      x0, x20
  00a96e34  mov      x1, xzr
  00a96e38  mov      x2, xzr
  00a96e3c  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96e40  tbz      w0, #0, #0xa96e64
  00a96e44  ldp      x20, x19, [sp, #0x60]
  00a96e48  ldp      x30, x21, [sp, #0x50]
  00a96e4c  ldp      d9, d8, [sp, #0x40]
  00a96e50  ldp      d11, d10, [sp, #0x30]
  00a96e54  ldp      d13, d12, [sp, #0x20]
  00a96e58  ldp      d15, d14, [sp, #0x10]
  00a96e5c  add      sp, sp, #0x70
  00a96e60  ret
```

### play_fly.part2 — `SoulStrengthenController$$play_fly` (limit=147, offset=0x104)

> 0xA96E64..0xA970AC；坐标/Instantiate/ExperienceBezierObj/Destroy 1.2s

```text
====================================================================================================
SoulStrengthenController$$play_fly
  VA=0xa96e64  offset=0xa92e64
  void SoulStrengthenController__play_fly (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a96e64  mov      x0, x19
  00a96e68  mov      x1, xzr
  00a96e6c  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a96e70  ldr      x8, [x19, #0x108]
  00a96e74  cbz      x8, #0xa970b0
  00a96e78  mov      x20, x0
  00a96e7c  mov      x0, x8
  00a96e80  mov      x1, xzr
  00a96e84  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a96e88  cbz      x20, #0xa970b0
  00a96e8c  mov      x0, x20
  00a96e90  mov      x1, xzr
  00a96e94  bl       #0x133a8fc        ; -> UnityEngine.Transform$$InverseTransformPoint
  00a96e98  mov      x0, x19
  00a96e9c  mov      x1, xzr
  00a96ea0  mov      v8.16b, v0.16b
  00a96ea4  mov      v9.16b, v1.16b
  00a96ea8  mov      v10.16b, v2.16b
  00a96eac  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a96eb0  ldr      x8, [x19, #0x110]
  00a96eb4  cbz      x8, #0xa970b0
  00a96eb8  mov      x20, x0
  00a96ebc  mov      x0, x8
  00a96ec0  mov      x1, xzr
  00a96ec4  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a96ec8  cbz      x20, #0xa970b0
  00a96ecc  mov      x0, x20
  00a96ed0  mov      x1, xzr
  00a96ed4  bl       #0x133a8fc        ; -> UnityEngine.Transform$$InverseTransformPoint
  00a96ed8  ldr      x0, [x21]
  00a96edc  ldr      x20, [x19, #0x118]
  00a96ee0  mov      v11.16b, v0.16b
  00a96ee4  mov      v12.16b, v1.16b
  00a96ee8  ldr      w8, [x0, #0xe0]
  00a96eec  mov      v13.16b, v2.16b
  00a96ef0  cbnz     w8, #0xa96ef8
  00a96ef4  bl       #0x9955dc
  00a96ef8  mov      x0, x20
  00a96efc  mov      x1, xzr
  00a96f00  mov      x2, xzr
  00a96f04  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a96f08  str      s11, [sp, #0xc]
  00a96f0c  tbz      w0, #0, #0xa96f54
  00a96f10  mov      x0, x19
  00a96f14  mov      x1, xzr
  00a96f18  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a96f1c  ldr      x8, [x19, #0x118]
  00a96f20  cbz      x8, #0xa970b0
  00a96f24  mov      x20, x0
  00a96f28  mov      x0, x8
  00a96f2c  mov      x1, xzr
  00a96f30  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a96f34  cbz      x20, #0xa970b0
  00a96f38  mov      x0, x20
  00a96f3c  mov      x1, xzr
  00a96f40  bl       #0x133a8fc        ; -> UnityEngine.Transform$$InverseTransformPoint
  00a96f44  mov      v14.16b, v0.16b
  00a96f48  mov      v15.16b, v1.16b
  00a96f4c  mov      v11.16b, v2.16b
  00a96f50  b        #0xa96f7c        ; -> SoulStrengthenController$$play_fly
  00a96f54  fsub     s0, s11, s8
  00a96f58  fmov     s1, #0.50000000
  00a96f5c  fsub     s2, s12, s9
  00a96f60  fsub     s3, s13, s10
  00a96f64  fmul     s0, s0, s1
  00a96f68  fmul     s2, s2, s1
  00a96f6c  fmul     s1, s3, s1
  00a96f70  fadd     s14, s8, s0
  00a96f74  fadd     s15, s9, s2
  00a96f78  fadd     s11, s10, s1
  00a96f7c  ldr      x20, [x19, #0x100]
  00a96f80  mov      x0, x19
  00a96f84  mov      x1, xzr
  00a96f88  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a96f8c  ldr      x8, [x21]
  00a96f90  mov      x19, x0
  00a96f94  ldr      w9, [x8, #0xe0]
  00a96f98  cbnz     w9, #0xa96fa4
  00a96f9c  mov      x0, x8
  00a96fa0  bl       #0x9955dc
  00a96fa4  adrp     x8, #0x15fb000
  00a96fa8  ldr      x8, [x8, #0xd70]
  00a96fac  mov      x0, x20
  00a96fb0  mov      x1, x19
  00a96fb4  mov      w2, wzr
  00a96fb8  ldr      x3, [x8]
  00a96fbc  bl       #0xbc3bc0        ; -> UnityEngine.Object$$Instantiate<object>
  00a96fc0  cbz      x0, #0xa970b0
  00a96fc4  adrp     x8, #0x15fb000
  00a96fc8  ldr      x8, [x8, #0x950]
  00a96fcc  mov      x19, x0
  00a96fd0  ldr      x1, [x8]
  00a96fd4  bl       #0xbb9370        ; -> UnityEngine.GameObject$$GetComponent<object>
  00a96fd8  cbz      x0, #0xa970b0
  00a96fdc  mov      v0.16b, v8.16b
  00a96fe0  mov      v1.16b, v9.16b
  00a96fe4  mov      v2.16b, v10.16b
  00a96fe8  mov      x1, xzr
  00a96fec  mov      x20, x0
  00a96ff0  bl       #0x1339cc0        ; -> UnityEngine.Transform$$set_localPosition
  00a96ff4  adrp     x21, #0x16d2000
  00a96ff8  ldrb     w8, [x21, #0xdfe]
  00a96ffc  cbnz     w8, #0xa97014
  00a97000  adrp     x0, #0x15fb000
  00a97004  ldr      x0, [x0, #0xab0]
  00a97008  bl       #0x9954b0
  00a9700c  mov      w8, #1
  00a97010  strb     w8, [x21, #0xdfe]
  00a97014  adrp     x8, #0x15fb000
  00a97018  ldr      x8, [x8, #0xab0]
  00a9701c  mov      x0, x20
  00a97020  mov      x1, xzr
  00a97024  ldr      x8, [x8]
  00a97028  ldr      x8, [x8, #0xb8]
  00a9702c  ldp      s0, s1, [x8, #0xc]
  00a97030  ldr      s2, [x8, #0x14]
  00a97034  bl       #0x133a1a4        ; -> UnityEngine.Transform$$set_localScale
  00a97038  adrp     x8, #0x15fc000
  00a9703c  ldr      x8, [x8, #0x788]
  00a97040  mov      x0, x19
  00a97044  ldr      x1, [x8]
  00a97048  bl       #0xbb9370        ; -> UnityEngine.GameObject$$GetComponent<object>
  00a9704c  cbz      x0, #0xa970b0
  00a97050  ldr      s0, [sp, #0xc]
  00a97054  mov      w8, #0x3f800000
  00a97058  stp      s8, s9, [x0, #0x20]
  00a9705c  stp      s10, s14, [x0, #0x28]
  00a97060  stp      s15, s11, [x0, #0x30]
  00a97064  stp      s0, s12, [x0, #0x38]
  00a97068  str      s13, [x0, #0x40]
  00a9706c  str      w8, [x0, #0x44]
  00a97070  mov      w1, #1
  00a97074  mov      x0, x19
  00a97078  mov      x2, xzr
  00a9707c  bl       #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a97080  adrp     x8, #0x376000
  00a97084  ldr      s0, [x8, #0xf90]
  00a97088  mov      x0, x19
  00a9708c  ldp      x20, x19, [sp, #0x60]
  00a97090  ldp      x30, x21, [sp, #0x50]
  00a97094  ldp      d9, d8, [sp, #0x40]
  00a97098  ldp      d11, d10, [sp, #0x30]
  00a9709c  ldp      d13, d12, [sp, #0x20]
  00a970a0  ldp      d15, d14, [sp, #0x10]
  00a970a4  mov      x1, xzr
  00a970a8  add      sp, sp, #0x70
  00a970ac  b        #0x1336290        ; -> UnityEngine.Object$$Destroy
```

### play_fly.error — `SoulStrengthenController$$play_fly` (limit=2, offset=0x350)

> 0xA970B0；NRE 抛出桩

```text
====================================================================================================
SoulStrengthenController$$play_fly
  VA=0xa970b0  offset=0xa930b0
  void SoulStrengthenController__play_fly (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a970b0  bl       #0x995700
  00a970b4  str      d8, [sp, #-0x30]!
```

### ExperienceBezierObj — `ExperienceBezierObj` (limit=200, offset=0x0)

> Start/random_curve/Update/bezier/.ctor

```text
====================================================================================================
ExperienceBezierObj$$Start
  VA=0xa82278  offset=0xa7e278
  void ExperienceBezierObj__Start (ExperienceBezierObj_o* __this, const MethodInfo* method);
  00a82278  stp      x30, x19, [sp, #-0x10]!
  00a8227c  ldp      s0, s1, [x0, #0x2c]
  00a82280  ldr      s2, [x0, #0x34]
  00a82284  mov      x19, x0
  00a82288  bl       #0xa8229c        ; -> ExperienceBezierObj$$random_curve
  00a8228c  stp      s0, s1, [x19, #0x48]
  00a82290  str      s2, [x19, #0x50]
  00a82294  ldp      x30, x19, [sp], #0x10
  00a82298  ret      
====================================================================================================
ExperienceBezierObj$$random_curve
  VA=0xa8229c  offset=0xa7e29c
  UnityEngine_Vector3_o ExperienceBezierObj__random_curve (UnityEngine_Vector3_o center, const MethodInfo* method);
  00a8229c  str      d12, [sp, #-0x30]!
  00a822a0  stp      d11, d10, [sp, #8]
  00a822a4  stp      d9, d8, [sp, #0x18]
  00a822a8  str      x30, [sp, #0x28]
  00a822ac  mov      x0, xzr
  00a822b0  mov      v8.16b, v2.16b
  00a822b4  mov      v9.16b, v1.16b
  00a822b8  mov      v10.16b, v0.16b
  00a822bc  bl       #0x1319538        ; -> UnityEngine.Screen$$get_width
  00a822c0  scvtf    s0, w0
  00a822c4  fmov     s1, #0.75000000
  00a822c8  mov      x0, xzr
  00a822cc  fmul     s11, s0, s1
  00a822d0  bl       #0x1319560        ; -> UnityEngine.Screen$$get_height
  00a822d4  scvtf    s1, w0
  00a822d8  fmov     s2, #0.25000000
  00a822dc  fsub     s0, s10, s11
  00a822e0  fmul     s12, s1, s2
  00a822e4  fadd     s1, s10, s11
  00a822e8  mov      x0, xzr
  00a822ec  bl       #0x132e64c        ; -> UnityEngine.Random$$Range
  00a822f0  mov      v10.16b, v0.16b
  00a822f4  fadd     s1, s9, s12
  00a822f8  mov      v0.16b, v9.16b
  00a822fc  mov      x0, xzr
  00a82300  bl       #0x132e64c        ; -> UnityEngine.Random$$Range
  00a82304  mov      v1.16b, v0.16b
  00a82308  mov      v0.16b, v10.16b
  00a8230c  mov      v2.16b, v8.16b
  00a82310  ldr      x30, [sp, #0x28]
  00a82314  ldp      d9, d8, [sp, #0x18]
  00a82318  ldp      d11, d10, [sp, #8]
  00a8231c  ldr      d12, [sp], #0x30
  00a82320  ret      
====================================================================================================
ExperienceBezierObj$$Update
  VA=0xa82324  offset=0xa7e324
  void ExperienceBezierObj__Update (ExperienceBezierObj_o* __this, const MethodInfo* method);
  00a82324  sub      sp, sp, #0x50
  00a82328  stp      d9, d8, [sp, #0x20]
  00a8232c  str      x30, [sp, #0x30]
  00a82330  stp      x20, x19, [sp, #0x40]
  00a82334  ldr      s8, [x0, #0x54]
  00a82338  mov      x19, x0
  00a8233c  mov      x0, xzr
  00a82340  bl       #0x13377bc        ; -> UnityEngine.Time$$get_unscaledDeltaTime
  00a82344  ldr      s1, [x19, #0x44]
  00a82348  fadd     s0, s8, s0
  00a8234c  fmov     s8, #1.00000000
  00a82350  str      s0, [x19, #0x54]
  00a82354  fdiv     s0, s0, s1
  00a82358  fmin     s1, s0, s8
  00a8235c  fcmp     s0, #0.0
  00a82360  fmov     s0, wzr
  00a82364  mov      x0, x19
  00a82368  mov      x1, xzr
  00a8236c  fcsel    s9, s1, s0, pl
  00a82370  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a82374  ldp      s0, s1, [x19, #0x20]
  00a82378  ldr      s2, [x19, #0x28]
  00a8237c  ldp      s3, s4, [x19, #0x48]
  00a82380  ldr      s5, [x19, #0x50]
  00a82384  ldr      x8, [x19, #0x38]
  00a82388  ldr      s6, [x19, #0x40]
  00a8238c  mov      x20, x0
  00a82390  str      s9, [sp, #0x10]
  00a82394  str      x8, [sp]
  00a82398  str      s6, [sp, #8]
  00a8239c  bl       #0xa823fc        ; -> ExperienceBezierObj$$bezier
  00a823a0  cbz      x20, #0xa823f8
  00a823a4  mov      x0, x20
  00a823a8  mov      x1, xzr
  00a823ac  bl       #0x1339cc0        ; -> UnityEngine.Transform$$set_localPosition
  00a823b0  fcmp     s9, s8
  00a823b4  b.ge     #0xa823cc
  00a823b8  ldp      x20, x19, [sp, #0x40]
  00a823bc  ldr      x30, [sp, #0x30]
  00a823c0  ldp      d9, d8, [sp, #0x20]
  00a823c4  add      sp, sp, #0x50
  00a823c8  ret      
====================================================================================================
ExperienceBezierObj$$bezier
  VA=0xa823fc  offset=0xa7e3fc
  UnityEngine_Vector3_o ExperienceBezierObj__bezier (UnityEngine_Vector3_o a, UnityEngine_Vector3_o b, UnityEngine_Vector3_o c, float t, const MethodInfo* method)
  00a823fc  ldr      s7, [sp, #0x10]
  00a82400  ldp      s16, s6, [sp, #4]
  00a82404  ldr      s17, [sp]
  00a82408  fmov     s18, #1.00000000
  00a8240c  fsub     s18, s18, s7
  00a82410  fmul     s19, s7, s7
  00a82414  fmul     s17, s17, s19
  00a82418  fmul     s16, s16, s19
  00a8241c  fmul     s6, s6, s19
  00a82420  fmul     s19, s18, s18
  00a82424  fadd     s18, s18, s18
  00a82428  fmul     s7, s18, s7
  00a8242c  fmul     s0, s0, s19
  00a82430  fmul     s1, s1, s19
  00a82434  fmul     s2, s2, s19
  00a82438  fmul     s3, s3, s7
  00a8243c  fmul     s4, s4, s7
  00a82440  fmul     s5, s5, s7
  00a82444  fadd     s0, s0, s3
  00a82448  fadd     s1, s1, s4
  00a8244c  fadd     s2, s2, s5
  00a82450  fadd     s0, s17, s0
  00a82454  fadd     s1, s16, s1
  00a82458  fadd     s2, s6, s2
  00a8245c  ret      
====================================================================================================
ExperienceBezierObj$$.ctor
  VA=0xa82460  offset=0xa7e460
  void ExperienceBezierObj___ctor (ExperienceBezierObj_o* __this, const MethodInfo* method);
  00a82460  mov      w8, #0x40400000
  00a82464  mov      x1, xzr
  00a82468  str      w8, [x0, #0x44]
  00a8246c  b        #0x1333e9c        ; -> UnityEngine.MonoBehaviour$$.ctor
  00a82470  stp      x30, x21, [sp, #-0x20]!
  00a82474  stp      x20, x19, [sp, #0x10]
  00a82478  adrp     x21, #0x16d2000
  00a8247c  adrp     x20, #0x15fb000
  00a82480  ldrb     w8, [x21, #0xdbc]
  00a82484  ldr      x20, [x20, #0x8e0]
  00a82488  mov      x19, x0
  00a8248c  tbnz     w8, #0, #0xa824a4
  00a82490  adrp     x0, #0x15fb000
  00a82494  ldr      x0, [x0, #0x8e0]
  00a82498  bl       #0x9954b0
  00a8249c  mov      w8, #1
  00a824a0  strb     w8, [x21, #0xdbc]
  00a824a4  ldr      x8, [x20]
  00a824a8  mov      x1, x19
  00a824ac  ldr      x8, [x8, #0xb8]
  00a824b0  str      x19, [x8]
  00a824b4  ldr      x8, [x20]
  00a824b8  ldp      x20, x19, [sp, #0x10]
  00a824bc  ldr      x0, [x8, #0xb8]
  00a824c0  ldp      x30, x21, [sp], #0x20
  00a824c4  b        #0x99545c
  00a824c8  stp      x30, x19, [sp, #-0x10]!
  00a824cc  ldr      w1, [x0, #0x28]
  00a824d0  mov      x19, x0
  00a824d4  bl       #0xa824ec        ; -> GameFlow$$apply_state
  00a824d8  ldr      w1, [x19, #0x28]
  00a824dc  fmov     s0, #1.00000000
  00a824e0  mov      x0, x19
  00a824e4  ldp      x30, x19, [sp], #0x10
  00a824e8  b        #0xa82610        ; -> GameFlow$$set_group_alpha
  00a824ec  stp      x30, x23, [sp, #-0x30]!
  00a824f0  stp      x22, x21, [sp, #0x10]
  00a824f4  stp      x20, x19, [sp, #0x20]
  00a824f8  adrp     x21, #0x16d2000
  00a824fc  ldrb     w8, [x21, #0xdbf]
  00a82500  mov      w20, w1
  00a82504  mov      x19, x0
  00a82508  tbnz     w8, #0, #0xa8252c
  00a8250c  adrp     x0, #0x15fb000
  00a82510  ldr      x0, [x0, #0x318]
  00a82514  bl       #0x9954b0
  00a82518  adrp     x0, #0x15fb000
  00a8251c  ldr      x0, [x0, #0x808]
  00a82520  bl       #0x9954b0
  00a82524  mov      w8, #1
  00a82528  strb     w8, [x21, #0xdbf]
  00a8252c  str      w20, [x19, #0x28]
  00a82530  bl       #0xa76508        ; -> AudioManager$$ensure
  00a82534  cmp      w20, #5
  00a82538  b.ne     #0xa8255c
  00a8253c  cbz      x0, #0xa825f8
  00a82540  adrp     x8, #0x15fb000
  00a82544  ldr      x8, [x8, #0x808]
  00a82548  ldr      x8, [x8]
  00a8254c  ldr      x8, [x8, #0xb8]
  00a82550  ldr      w1, [x8]
  00a82554  bl       #0xa76b30        ; -> AudioManager$$play_world
  00a82558  b        #0xa82564        ; -> GameFlow$$apply_state
  00a8255c  cbz      x0, #0xa825f8
  00a82560  bl       #0xa76930        ; -> AudioManager$$play_menu
  00a82564  ldr      x8, [x19, #0x20]
  00a82568  cbz      x8, #0xa825fc
  00a8256c  adrp     x22, #0x15fb000
  00a82570  ldr      x22, [x22, #0x318]
  00a82574  mov      x21, xzr
  00a82578  mov      w23, w20
  00a8257c  ldr      w9, [x8, #0x18]
  00a82580  cmp      x21, w9, sxtw
  00a82584  b.ge     #0xa825fc
  00a82588  cmp      x21, x9
  00a8258c  b.hs     #0xa8260c
  00a82590  ldr      x0, [x22]
  00a82594  add      x8, x8, x21, lsl #3
  00a82598  ldr      x20, [x8, #0x20]
  00a8259c  ldr      w9, [x0, #0xe0]
  00a825a0  cbnz     w9, #0xa825a8
  00a825a4  bl       #0x9955dc
  00a825a8  mov      x0, x20
  00a825ac  mov      x1, xzr
  00a825b0  mov      x2, xzr
  00a825b4  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a825b8  tbz      w0, #0, #0xa825ec
  00a825bc  ldr      x8, [x19, #0x20]
  00a825c0  cbz      x8, #0xa825f8
  00a825c4  ldr      w9, [x8, #0x18]
  00a825c8  cmp      x21, x9
  00a825cc  b.hs     #0xa8260c
  00a825d0  add      x8, x8, x21, lsl #3
  00a825d4  ldr      x0, [x8, #0x20]
  00a825d8  cbz      x0, #0xa825f8
  00a825dc  cmp      x23, x21
  00a825e0  cset     w1, eq
  00a825e4  mov      x2, xzr
  00a825e8  bl       #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a825ec  ldr      x8, [x19, #0x20]
  00a825f0  add      x21, x21, #1
  00a825f4  cbnz     x8, #0xa8257c
  00a825f8  bl       #0x995700
  00a825fc  ldp      x20, x19, [sp, #0x20]
  00a82600  ldp      x22, x21, [sp, #0x10]
  00a82604  ldp      x30, x23, [sp], #0x30
  00a82608  ret
```

### ExperienceBezierObj.Update.tail — `ExperienceBezierObj$$Update` (limit=12, offset=0xa8)

> t>=1 → SetActive(false)

```text
====================================================================================================
ExperienceBezierObj$$Update
  VA=0xa823cc  offset=0xa7e3cc
  void ExperienceBezierObj__Update (ExperienceBezierObj_o* __this, const MethodInfo* method);
  00a823cc  mov      x0, x19
  00a823d0  mov      x1, xzr
  00a823d4  bl       #0x13302b0        ; -> UnityEngine.Component$$get_gameObject
  00a823d8  cbz      x0, #0xa823f8
  00a823dc  ldp      x20, x19, [sp, #0x40]
  00a823e0  ldr      x30, [sp, #0x30]
  00a823e4  ldp      d9, d8, [sp, #0x20]
  00a823e8  mov      w1, wzr
  00a823ec  mov      x2, xzr
  00a823f0  add      sp, sp, #0x50
  00a823f4  b        #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a823f8  bl       #0x995700
```

### ExpBallTrail — `ExpBallTrail$$` (limit=340, offset=0x0)

> Start/LateUpdate/OnDestroy/ctor/cctor；3 层拖尾 90/72/54、history[2+5i]

```text
====================================================================================================
ExpBallTrail$$Start
  VA=0xa819a4  offset=0xa7d9a4
  void ExpBallTrail__Start (ExpBallTrail_o* __this, const MethodInfo* method);
  00a819a4  str      d14, [sp, #-0xa0]!
  00a819a8  stp      d13, d12, [sp, #0x10]
  00a819ac  stp      d11, d10, [sp, #0x20]
  00a819b0  stp      d9, d8, [sp, #0x30]
  00a819b4  stp      x29, x30, [sp, #0x40]
  00a819b8  stp      x28, x27, [sp, #0x50]
  00a819bc  stp      x26, x25, [sp, #0x60]
  00a819c0  stp      x24, x23, [sp, #0x70]
  00a819c4  stp      x22, x21, [sp, #0x80]
  00a819c8  stp      x20, x19, [sp, #0x90]
  00a819cc  adrp     x20, #0x16d2000
  00a819d0  ldrb     w8, [x20, #0xdb7]
  00a819d4  mov      x19, x0
  00a819d8  tbnz     w8, #0, #0xa81a74
  00a819dc  adrp     x0, #0x15fb000
  00a819e0  ldr      x0, [x0, #0xb00]
  00a819e4  bl       #0x9954b0
  00a819e8  adrp     x0, #0x15fb000
  00a819ec  ldr      x0, [x0, #0xb08]
  00a819f0  bl       #0x9954b0
  00a819f4  adrp     x0, #0x15fb000
  00a819f8  ldr      x0, [x0, #0x9b0]
  00a819fc  bl       #0x9954b0
  00a81a00  adrp     x0, #0x15fb000
  00a81a04  ldr      x0, [x0, #0x950]
  00a81a08  bl       #0x9954b0
  00a81a0c  adrp     x0, #0x15fb000
  00a81a10  ldr      x0, [x0, #0x328]
  00a81a14  bl       #0x9954b0
  00a81a18  adrp     x0, #0x15fb000
  00a81a1c  ldr      x0, [x0, #0xb10]
  00a81a20  bl       #0x9954b0
  00a81a24  adrp     x0, #0x15fb000
  00a81a28  ldr      x0, [x0, #0x9b8]
  00a81a2c  bl       #0x9954b0
  00a81a30  adrp     x0, #0x15fb000
  00a81a34  ldr      x0, [x0, #0xb18]
  00a81a38  bl       #0x9954b0
  00a81a3c  adrp     x0, #0x15fb000
  00a81a40  ldr      x0, [x0, #0x938]
  00a81a44  bl       #0x9954b0
  00a81a48  adrp     x0, #0x15fb000
  00a81a4c  ldr      x0, [x0, #0x930]
  00a81a50  bl       #0x9954b0
  00a81a54  adrp     x0, #0x15fb000
  00a81a58  ldr      x0, [x0, #0x940]
  00a81a5c  bl       #0x9954b0
  00a81a60  adrp     x0, #0x15fb000
  00a81a64  ldr      x0, [x0, #0xb20]
  00a81a68  bl       #0x9954b0
  00a81a6c  mov      w8, #1
  00a81a70  strb     w8, [x20, #0xdb7]
  00a81a74  str      wzr, [sp, #0xc]
  00a81a78  ldr      x20, [x19, #0x30]
  00a81a7c  mov      x0, x19
  00a81a80  mov      x1, xzr
  00a81a84  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a81a88  cbz      x0, #0xa81e98
  00a81a8c  mov      x1, xzr
  00a81a90  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a81a94  cbz      x20, #0xa81e98
  00a81a98  adrp     x9, #0x15fb000
  00a81a9c  ldr      x9, [x9, #0xb18]
  00a81aa0  ldr      w10, [x20, #0x1c]
  00a81aa4  ldr      x8, [x20, #0x10]
  00a81aa8  ldr      x9, [x9]
  00a81aac  add      w10, w10, #1
  00a81ab0  str      w10, [x20, #0x1c]
  00a81ab4  cbz      x8, #0xa81e98
  00a81ab8  ldrsw    x10, [x20, #0x18]
  00a81abc  ldr      w11, [x8, #0x18]
  00a81ac0  adrp     x21, #0x15fb000
  00a81ac4  ldr      x21, [x21, #0xb10]
  00a81ac8  cmp      w10, w11
  00a81acc  b.hs     #0xa81aec
  00a81ad0  mov      w11, #0xc
  00a81ad4  add      w9, w10, #1
  00a81ad8  madd     x8, x10, x11, x8
  00a81adc  str      w9, [x20, #0x18]
  00a81ae0  stp      s0, s1, [x8, #0x20]
  00a81ae4  str      s2, [x8, #0x28]
  00a81ae8  b        #0xa81b00        ; -> ExpBallTrail$$Start
  00a81aec  ldr      x8, [x9, #0x20]
  00a81af0  mov      x0, x20
  00a81af4  ldr      x8, [x8, #0xc0]
  00a81af8  ldr      x1, [x8, #0x70]
  00a81afc  bl       #0xe4f764        ; -> System.Collections.Generic.List<Vector3>$$AddWithResize
  00a81b00  ldr      x0, [x21]
  00a81b04  mov      w1, #3
  00a81b08  bl       #0x995554
  00a81b0c  mov      x20, x19
  00a81b10  str      x0, [x20, #0x38]!
  00a81b14  mov      x1, x0
  00a81b18  mov      x0, x20
  00a81b1c  bl       #0x99545c
  00a81b20  ldr      x8, [x20]
  00a81b24  cbz      x8, #0xa81e98
  00a81b28  adrp     x9, #0x377000
  00a81b2c  ldr      s8, [x9, #0x80]
  00a81b30  adrp     x9, #0x376000
  00a81b34  adrp     x25, #0x15fb000
  00a81b38  adrp     x26, #0x15fb000
  00a81b3c  adrp     x27, #0x15fb000
  00a81b40  ldr      s9, [x9, #0xf10]
  00a81b44  adrp     x9, #0x377000
  00a81b48  ldr      x25, [x25, #0x950]
  00a81b4c  ldr      x26, [x26, #0x9b0]
  00a81b50  ldr      x27, [x27, #0xb08]
  00a81b54  ldr      s10, [x9, #0x11c]
  00a81b58  mov      x28, xzr
  00a81b5c  mov      w29, #0x20
  00a81b60  fmov     s11, #1.00000000
  00a81b64  fmov     s12, #3.00000000
  00a81b68  fmov     s13, wzr
  00a81b6c  ldrsw    x8, [x8, #0x18]
  00a81b70  cmp      x28, x8
  00a81b74  b.ge     #0xa81e9c
  00a81b78  add      x24, x28, #1
  00a81b7c  add      x0, sp, #0xc
  00a81b80  mov      x1, xzr
  00a81b84  str      w24, [sp, #0xc]
  00a81b88  bl       #0x11c101c        ; -> System.Int32$$ToString
  00a81b8c  adrp     x8, #0x15fb000
  00a81b90  ldr      x8, [x8, #0xb20]
  00a81b94  mov      x1, x0
  00a81b98  mov      x2, xzr
  00a81b9c  ldr      x8, [x8]
  00a81ba0  mov      x0, x8
  00a81ba4  bl       #0x10cb2ac        ; -> System.String$$Concat
  00a81ba8  adrp     x8, #0x15fb000
  00a81bac  ldr      x8, [x8, #0x930]
  00a81bb0  mov      x21, x0
  00a81bb4  mov      w1, #3
  00a81bb8  ldr      x8, [x8]
  00a81bbc  mov      x0, x8
  00a81bc0  bl       #0x995554
  00a81bc4  adrp     x8, #0x15fb000
  00a81bc8  ldr      x8, [x8, #0x940]
  00a81bcc  adrp     x10, #0x15fb000
  00a81bd0  mov      x22, x0
  00a81bd4  ldr      x8, [x8]
  00a81bd8  ldr      w9, [x8, #0xe0]
  00a81bdc  ldr      x10, [x10, #0x938]
  00a81be0  ldr      x23, [x10]
  00a81be4  cbnz     w9, #0xa81bf0
  00a81be8  mov      x0, x8
  00a81bec  bl       #0x9955dc
  00a81bf0  mov      x0, x23
  00a81bf4  mov      x1, xzr
  00a81bf8  bl       #0x11d6eb0        ; -> System.Type$$GetTypeFromHandle
  00a81bfc  cbz      x22, #0xa81e98
  00a81c00  mov      x23, x0
  00a81c04  cbz      x0, #0xa81c1c
  00a81c08  ldr      x8, [x22]
  00a81c0c  mov      x0, x23
  00a81c10  ldr      x1, [x8, #0x40]
  00a81c14  bl       #0x9955e0
  00a81c18  cbz      x0, #0xa81ecc
  00a81c1c  ldr      w8, [x22, #0x18]
  00a81c20  cbz      w8, #0xa81ec8
  00a81c24  mov      x0, x22
  00a81c28  str      x23, [x0, #0x20]!
  00a81c2c  mov      x1, x23
  00a81c30  bl       #0x99545c
  00a81c34  adrp     x8, #0x15fb000
  00a81c38  ldr      x8, [x8, #0xb00]
  00a81c3c  mov      x1, xzr
  00a81c40  ldr      x0, [x8]
  00a81c44  bl       #0x11d6eb0        ; -> System.Type$$GetTypeFromHandle
  00a81c48  mov      x23, x0
  00a81c4c  cbz      x0, #0xa81c64
  00a81c50  ldr      x8, [x22]
  00a81c54  mov      x0, x23
  00a81c58  ldr      x1, [x8, #0x40]
  00a81c5c  bl       #0x9955e0
  00a81c60  cbz      x0, #0xa81ecc
  00a81c64  ldr      w8, [x22, #0x18]
  00a81c68  cmp      w8, #1
  00a81c6c  b.ls     #0xa81ec8
  00a81c70  mov      x0, x22
  00a81c74  str      x23, [x0, #0x28]!
  00a81c78  mov      x1, x23
  00a81c7c  bl       #0x99545c
  00a81c80  adrp     x8, #0x15fb000
  00a81c84  ldr      x8, [x8, #0x9b8]
  00a81c88  mov      x1, xzr
  00a81c8c  ldr      x0, [x8]
  00a81c90  bl       #0x11d6eb0        ; -> System.Type$$GetTypeFromHandle
  00a81c94  mov      x23, x0
  00a81c98  cbz      x0, #0xa81cb0
  00a81c9c  ldr      x8, [x22]
  00a81ca0  mov      x0, x23
  00a81ca4  ldr      x1, [x8, #0x40]
  00a81ca8  bl       #0x9955e0
  00a81cac  cbz      x0, #0xa81ecc
  00a81cb0  ldr      w8, [x22, #0x18]
  00a81cb4  cmp      w8, #2
  00a81cb8  b.ls     #0xa81ec8
  00a81cbc  mov      x0, x22
  00a81cc0  str      x23, [x0, #0x30]!
  00a81cc4  mov      x1, x23
  00a81cc8  bl       #0x99545c
  00a81ccc  adrp     x8, #0x15fb000
  00a81cd0  ldr      x8, [x8, #0x328]
  00a81cd4  ldr      x0, [x8]
  00a81cd8  bl       #0x9956f0
  00a81cdc  mov      x1, x21
  00a81ce0  mov      x2, x22
  00a81ce4  mov      x3, xzr
  00a81ce8  mov      x23, x0
  00a81cec  bl       #0x1332ce4        ; -> UnityEngine.GameObject$$.ctor
  00a81cf0  cbz      x23, #0xa81e98
  00a81cf4  ldr      x1, [x25]
  00a81cf8  mov      x0, x23
  00a81cfc  bl       #0xbb9370        ; -> UnityEngine.GameObject$$GetComponent<object>
  00a81d00  mov      x21, x0
  00a81d04  mov      x0, x19
  00a81d08  mov      x1, xzr
  00a81d0c  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a81d10  cbz      x0, #0xa81e98
  00a81d14  mov      x1, xzr
  00a81d18  bl       #0x13399e0        ; -> UnityEngine.Transform$$get_parent
  00a81d1c  cbz      x21, #0xa81e98
  00a81d20  mov      x1, x0
  00a81d24  mov      x0, x21
  00a81d28  mov      w2, wzr
  00a81d2c  mov      x3, xzr
  00a81d30  bl       #0x133a410        ; -> UnityEngine.Transform$$SetParent
  00a81d34  ldp      s0, s1, [x19, #0x28]
  00a81d38  sub      x22, x24, #1
  00a81d3c  scvtf    s14, w22
  00a81d40  fmul     s2, s14, s8
  00a81d44  fadd     s2, s2, s11
  00a81d48  fmul     s0, s2, s0
  00a81d4c  fmul     s1, s2, s1
  00a81d50  mov      x0, x21
  00a81d54  mov      x1, xzr
  00a81d58  bl       #0x1339124        ; -> UnityEngine.RectTransform$$set_sizeDelta
  00a81d5c  mov      x0, x19
  00a81d60  mov      x1, xzr
  00a81d64  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a81d68  cbz      x0, #0xa81e98
  00a81d6c  mov      x1, xzr
  00a81d70  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a81d74  mov      x0, x21
  00a81d78  mov      x1, xzr
  00a81d7c  bl       #0x1339b88        ; -> UnityEngine.Transform$$set_position
  00a81d80  ldr      x1, [x26]
  00a81d84  mov      x0, x23
  00a81d88  bl       #0xbb9370        ; -> UnityEngine.GameObject$$GetComponent<object>
  00a81d8c  cbz      x0, #0xa81e98
  00a81d90  ldr      x1, [x19, #0x20]
  00a81d94  mov      x2, xzr
  00a81d98  mov      x21, x0
  00a81d9c  bl       #0x13a4080        ; -> UnityEngine.UI.Image$$set_sprite
  00a81da0  ldr      x8, [x21]
  00a81da4  mov      x0, x21
  00a81da8  mov      w1, wzr
  00a81dac  ldr      x9, [x8, #0x2c8]
  00a81db0  ldr      x2, [x8, #0x2d0]
  00a81db4  blr      x9
  00a81db8  ldr      x0, [x27]
  00a81dbc  ldr      w8, [x0, #0xe0]
  00a81dc0  cbnz     w8, #0xa81dcc
  00a81dc4  bl       #0x9955dc
  00a81dc8  ldr      x0, [x27]
  00a81dcc  ldr      x8, [x0, #0xb8]
  00a81dd0  add      x22, x22, #1
  00a81dd4  scvtf    s0, w22
  00a81dd8  fdiv     s0, s0, s12
  00a81ddc  ldr      x9, [x21]
  00a81de0  fmin     s1, s0, s11
  00a81de4  fcmp     s0, #0.0
  00a81de8  ldp      q0, q2, [x8]
  00a81dec  fcsel    s1, s1, s13, pl
  00a81df0  ldr      x8, [x9, #0x2a8]
  00a81df4  ldr      x1, [x9, #0x2b0]
  00a81df8  fsub     v2.4s, v2.4s, v0.4s
  00a81dfc  fmul     v1.4s, v2.4s, v1.s[0]
  00a81e00  fadd     v0.4s, v0.4s, v1.4s
  00a81e04  mov      s1, v0.s[1]
  00a81e08  mov      s2, v0.s[2]
  00a81e0c  mov      s3, v0.s[3]
  00a81e10  mov      x0, x21
  00a81e14  blr      x8
  00a81e18  ldr      x8, [x21]
  00a81e1c  mov      x0, x21
  00a81e20  ldr      x9, [x8, #0x298]
  00a81e24  ldr      x1, [x8, #0x2a0]
  00a81e28  blr      x9
  00a81e2c  ldr      x8, [x21]
  00a81e30  fmul     s3, s14, s9
  00a81e34  fadd     s3, s3, s10
  00a81e38  mov      x0, x21
  00a81e3c  ldr      x9, [x8, #0x2a8]
  00a81e40  ldr      x1, [x8, #0x2b0]
  00a81e44  blr      x9
  00a81e48  ldr      x23, [x20]
  00a81e4c  cbz      x23, #0xa81e98
  00a81e50  ldr      x8, [x23]
  00a81e54  mov      x0, x21
  00a81e58  ldr      x1, [x8, #0x40]
  00a81e5c  bl       #0x9955e0
  00a81e60  cbz      x0, #0xa81ecc
  00a81e64  ldr      w8, [x23, #0x18]
  00a81e68  sub      x22, x22, #1
  00a81e6c  cmp      x22, x8
  00a81e70  b.hs     #0xa81ec8
  00a81e74  add      x8, x23, x28, lsl #3
  00a81e78  add      x0, x23, x29
  00a81e7c  mov      x1, x21
  00a81e80  str      x21, [x8, #0x20]
  00a81e84  bl       #0x99545c
  00a81e88  ldr      x8, [x20]
  00a81e8c  add      x29, x29, #8
  00a81e90  add      x28, x22, #1
  00a81e94  cbnz     x8, #0xa81b6c
  00a81e98  bl       #0x995700
  00a81e9c  ldp      x20, x19, [sp, #0x90]
  00a81ea0  ldp      x22, x21, [sp, #0x80]
  00a81ea4  ldp      x24, x23, [sp, #0x70]
  00a81ea8  ldp      x26, x25, [sp, #0x60]
  00a81eac  ldp      x28, x27, [sp, #0x50]
  00a81eb0  ldp      x29, x30, [sp, #0x40]
  00a81eb4  ldp      d9, d8, [sp, #0x30]
  00a81eb8  ldp      d11, d10, [sp, #0x20]
  00a81ebc  ldp      d13, d12, [sp, #0x10]
  00a81ec0  ldr      d14, [sp], #0xa0
  00a81ec4  ret      
====================================================================================================
ExpBallTrail$$LateUpdate
  VA=0xa81ed8  offset=0xa7ded8
  void ExpBallTrail__LateUpdate (ExpBallTrail_o* __this, const MethodInfo* method);
  00a81ed8  stp      x30, x25, [sp, #-0x40]!
  00a81edc  stp      x24, x23, [sp, #0x10]
  00a81ee0  stp      x22, x21, [sp, #0x20]
  00a81ee4  stp      x20, x19, [sp, #0x30]
  00a81ee8  adrp     x20, #0x16d2000
  00a81eec  ldrb     w8, [x20, #0xdb8]
  00a81ef0  mov      x19, x0
  00a81ef4  tbnz     w8, #0, #0xa81f3c
  00a81ef8  adrp     x0, #0x15fb000
  00a81efc  ldr      x0, [x0, #0xb28]
  00a81f00  bl       #0x9954b0
  00a81f04  adrp     x0, #0x15fb000
  00a81f08  ldr      x0, [x0, #0xb30]
  00a81f0c  bl       #0x9954b0
  00a81f10  adrp     x0, #0x15fb000
  00a81f14  ldr      x0, [x0, #0xb38]
  00a81f18  bl       #0x9954b0
  00a81f1c  adrp     x0, #0x15fb000
  00a81f20  ldr      x0, [x0, #0xb40]
  00a81f24  bl       #0x9954b0
  00a81f28  adrp     x0, #0x15fb000
  00a81f2c  ldr      x0, [x0, #0x318]
  00a81f30  bl       #0x9954b0
  00a81f34  mov      w8, #1
  00a81f38  strb     w8, [x20, #0xdb8]
  00a81f3c  ldr      x20, [x19, #0x30]
  00a81f40  mov      x0, x19
  00a81f44  mov      x1, xzr
  00a81f48  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a81f4c  cbz      x0, #0xa82074
  00a81f50  mov      x1, xzr
  00a81f54  bl       #0x1339ae8        ; -> UnityEngine.Transform$$get_position
  00a81f58  cbz      x20, #0xa82074
  00a81f5c  adrp     x8, #0x15fb000
  00a81f60  ldr      x8, [x8, #0xb28]
  00a81f64  mov      x0, x20
  00a81f68  mov      w1, wzr
  00a81f6c  ldr      x2, [x8]
  00a81f70  bl       #0xe503e0        ; -> System.Collections.Generic.List<Vector3>$$Insert
  00a81f74  ldr      x0, [x19, #0x30]
  00a81f78  cbz      x0, #0xa82074
  00a81f7c  ldr      w8, [x0, #0x18]
  00a81f80  cmp      w8, #0x19
  00a81f84  b.lt     #0xa81f9c
  00a81f88  adrp     x9, #0x15fb000
  00a81f8c  ldr      x9, [x9, #0xb30]
  00a81f90  sub      w1, w8, #1
  00a81f94  ldr      x2, [x9]
  00a81f98  bl       #0xe50e50        ; -> System.Collections.Generic.List<Vector3>$$RemoveAt
  00a81f9c  ldr      x8, [x19, #0x38]
  00a81fa0  cbz      x8, #0xa82074
  00a81fa4  adrp     x22, #0x15fb000
  00a81fa8  adrp     x23, #0x15fb000
  00a81fac  ldr      x22, [x22, #0x318]
  00a81fb0  ldr      x23, [x23, #0xb40]
  00a81fb4  mov      w24, #2
  00a81fb8  mov      w25, #4
  00a81fbc  ldr      w9, [x8, #0x18]
  00a81fc0  sub      x21, x25, #4
  00a81fc4  cmp      x21, w9, sxtw
  00a81fc8  b.ge     #0xa82078
  00a81fcc  cmp      x21, x9
  00a81fd0  b.hs     #0xa8208c
  00a81fd4  ldr      x0, [x22]
  00a81fd8  ldr      x20, [x8, x25, lsl #3]
  00a81fdc  ldr      w9, [x0, #0xe0]
  00a81fe0  cbnz     w9, #0xa81fe8
  00a81fe4  bl       #0x9955dc
  00a81fe8  mov      x0, x20
  00a81fec  mov      x1, xzr
  00a81ff0  mov      x2, xzr
  00a81ff4  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a81ff8  tbnz     w0, #0, #0xa82064
  00a81ffc  ldr      x8, [x19, #0x30]
  00a82000  cbz      x8, #0xa82074
  00a82004  ldr      w9, [x8, #0x18]
  00a82008  ldr      x8, [x19, #0x38]
  00a8200c  sub      w9, w9, #1
  00a82010  cmp      w9, w24
  00a82014  csel     w20, w9, w24, lt
  00a82018  cbz      x8, #0xa82074
  00a8201c  ldr      w9, [x8, #0x18]
  00a82020  cmp      x21, x9
  00a82024  b.hs     #0xa8208c
  00a82028  ldr      x0, [x8, x25, lsl #3]
  00a8202c  cbz      x0, #0xa82074
  00a82030  mov      x1, xzr
  00a82034  bl       #0x13ac6c4        ; -> UnityEngine.UI.Graphic$$get_rectTransform
  00a82038  ldr      x8, [x19, #0x30]
  00a8203c  cbz      x8, #0xa82074
  00a82040  ldr      x2, [x23]
  00a82044  mov      x21, x0
  00a82048  mov      x0, x8
  00a8204c  mov      w1, w20
  00a82050  bl       #0xe4f434        ; -> System.Collections.Generic.List<Vector3>$$get_Item
  00a82054  cbz      x21, #0xa82074
  00a82058  mov      x0, x21
  00a8205c  mov      x1, xzr
  00a82060  bl       #0x1339b88        ; -> UnityEngine.Transform$$set_position
  00a82064  ldr      x8, [x19, #0x38]
  00a82068  add      x25, x25, #1
  00a8206c  add      w24, w24, #5
  00a82070  cbnz     x8, #0xa81fbc
  00a82074  bl       #0x995700
  00a82078  ldp      x20, x19, [sp, #0x30]
  00a8207c  ldp      x22, x21, [sp, #0x20]
  00a82080  ldp      x24, x23, [sp, #0x10]
  00a82084  ldp      x30, x25, [sp], #0x40
  00a82088  ret      
====================================================================================================
ExpBallTrail$$OnDestroy
  VA=0xa82090  offset=0xa7e090
  void ExpBallTrail__OnDestroy (ExpBallTrail_o* __this, const MethodInfo* method);
  00a82090  stp      x30, x23, [sp, #-0x30]!
  00a82094  stp      x22, x21, [sp, #0x10]
  00a82098  stp      x20, x19, [sp, #0x20]
  00a8209c  adrp     x20, #0x16d2000
  00a820a0  ldrb     w8, [x20, #0xdb9]
  00a820a4  mov      x19, x0
  00a820a8  tbnz     w8, #0, #0xa820c0
  00a820ac  adrp     x0, #0x15fb000
  00a820b0  ldr      x0, [x0, #0x318]
  00a820b4  bl       #0x9954b0
  00a820b8  mov      w8, #1
  00a820bc  strb     w8, [x20, #0xdb9]
  00a820c0  ldr      x8, [x19, #0x38]
  00a820c4  cbz      x8, #0xa8216c
  00a820c8  adrp     x21, #0x15fb000
  00a820cc  ldr      x21, [x21, #0x318]
  00a820d0  mov      w22, #4
  00a820d4  ldr      w9, [x8, #0x18]
  00a820d8  sub      x23, x22, #4
  00a820dc  cmp      x23, w9, sxtw
  00a820e0  b.ge     #0xa8216c
  00a820e4  cmp      x23, x9
  00a820e8  b.hs     #0xa8217c
  00a820ec  ldr      x0, [x21]
  00a820f0  ldr      x20, [x8, x22, lsl #3]
  00a820f4  ldr      w9, [x0, #0xe0]
  00a820f8  cbnz     w9, #0xa82100
  00a820fc  bl       #0x9955dc
  00a82100  mov      x0, x20
  00a82104  mov      x1, xzr
  00a82108  mov      x2, xzr
  00a8210c  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a82110  tbz      w0, #0, #0xa8215c
  00a82114  ldr      x8, [x19, #0x38]
  00a82118  cbz      x8, #0xa82168
  00a8211c  ldr      w9, [x8, #0x18]
  00a82120  cmp      x23, x9
  00a82124  b.hs     #0xa8217c
  00a82128  ldr      x0, [x8, x22, lsl #3]
  00a8212c  cbz      x0, #0xa82168
  00a82130  mov      x1, xzr
  00a82134  bl       #0x13302b0        ; -> UnityEngine.Component$$get_gameObject
  00a82138  ldr      x8, [x21]
  00a8213c  mov      x20, x0
  00a82140  ldr      w9, [x8, #0xe0]
  00a82144  cbnz     w9, #0xa82150
  00a82148  mov      x0, x8
  00a8214c  bl       #0x9955dc
  00a82150  mov      x0, x20
  00a82154  mov      x1, xzr
  00a82158  bl       #0x13362dc        ; -> UnityEngine.Object$$Destroy
  00a8215c  ldr      x8, [x19, #0x38]
  00a82160  add      x22, x22, #1
  00a82164  cbnz     x8, #0xa820d4
  00a82168  bl       #0x995700
  00a8216c  ldp      x20, x19, [sp, #0x20]
  00a82170  ldp      x22, x21, [sp, #0x10]
  00a82174  ldp      x30, x23, [sp], #0x30
  00a82178  ret      
====================================================================================================
ExpBallTrail$$.ctor
  VA=0xa82180  offset=0xa7e180
  void ExpBallTrail___ctor (ExpBallTrail_o* __this, const MethodInfo* method);
  00a82180  str      x30, [sp, #-0x30]!
  00a82184  stp      x22, x21, [sp, #0x10]
  00a82188  stp      x20, x19, [sp, #0x20]
  00a8218c  adrp     x22, #0x16d2000
  00a82190  adrp     x21, #0x15fb000
  00a82194  adrp     x20, #0x15fb000
  00a82198  ldrb     w8, [x22, #0xdba]
  00a8219c  ldr      x21, [x21, #0xb48]
  00a821a0  ldr      x20, [x20, #0xb50]
  00a821a4  mov      x19, x0
  00a821a8  tbnz     w8, #0, #0xa821cc
  00a821ac  adrp     x0, #0x15fb000
  00a821b0  ldr      x0, [x0, #0xb50]
  00a821b4  bl       #0x9954b0
  00a821b8  adrp     x0, #0x15fb000
  00a821bc  ldr      x0, [x0, #0xb48]
  00a821c0  bl       #0x9954b0
  00a821c4  mov      w8, #1
  00a821c8  strb     w8, [x22, #0xdba]
  00a821cc  mov      w8, #0x42b40000
  00a821d0  dup      v0.2s, w8
  00a821d4  str      d0, [x19, #0x28]
  00a821d8  ldr      x0, [x21]
  00a821dc  bl       #0x9956f0
  00a821e0  ldr      x1, [x20]
  00a821e4  mov      x20, x0
  00a821e8  bl       #0xe4eed8        ; -> System.Collections.Generic.List<Vector3>$$.ctor
  00a821ec  mov      x0, x19
  00a821f0  str      x20, [x0, #0x30]!
  00a821f4  mov      x1, x20
  00a821f8  bl       #0x99545c
  00a821fc  mov      x0, x19
  00a82200  ldp      x20, x19, [sp, #0x20]
  00a82204  ldp      x22, x21, [sp, #0x10]
  00a82208  mov      x1, xzr
  00a8220c  ldr      x30, [sp], #0x30
  00a82210  b        #0x1333e9c        ; -> UnityEngine.MonoBehaviour$$.ctor
  00a82214  str      x30, [sp, #-0x20]!
  00a82218  stp      x20, x19, [sp, #0x10]
  00a8221c  adrp     x20, #0x16d2000
  00a82220  adrp     x19, #0x15fb000
  00a82224  ldrb     w8, [x20, #0xdbb]
  00a82228  ldr      x19, [x19, #0xb08]
  00a8222c  tbnz     w8, #0, #0xa82244
  00a82230  adrp     x0, #0x15fb000
  00a82234  ldr      x0, [x0, #0xb08]
  00a82238  bl       #0x9954b0
  00a8223c  mov      w8, #1
  00a82240  strb     w8, [x20, #0xdbb]
  00a82244  ldr      x8, [x19]
  00a82248  adrp     x9, #0x377000
  00a8224c  ldr      q0, [x9, #0xc90]
  00a82250  adrp     x9, #0x377000
  00a82254  ldr      x8, [x8, #0xb8]
  00a82258  str      q0, [x8]
  00a8225c  ldr      x8, [x19]
  00a82260  ldr      q0, [x9, #0x9f0]
  00a82264  ldp      x20, x19, [sp, #0x10]
  00a82268  ldr      x8, [x8, #0xb8]
  00a8226c  str      q0, [x8, #0x10]
  00a82270  ldr      x30, [sp], #0x20
  00a82274  ret      
====================================================================================================
ExpBallTrail$$.cctor
  VA=0xa82214  offset=0xa7e214
  void ExpBallTrail___cctor (const MethodInfo* method);
  00a82214  str      x30, [sp, #-0x20]!
  00a82218  stp      x20, x19, [sp, #0x10]
  00a8221c  adrp     x20, #0x16d2000
  00a82220  adrp     x19, #0x15fb000
  00a82224  ldrb     w8, [x20, #0xdbb]
  00a82228  ldr      x19, [x19, #0xb08]
  00a8222c  tbnz     w8, #0, #0xa82244
  00a82230  adrp     x0, #0x15fb000
  00a82234  ldr      x0, [x0, #0xb08]
  00a82238  bl       #0x9954b0
  00a8223c  mov      w8, #1
  00a82240  strb     w8, [x20, #0xdbb]
  00a82244  ldr      x8, [x19]
  00a82248  adrp     x9, #0x377000
  00a8224c  ldr      q0, [x9, #0xc90]
  00a82250  adrp     x9, #0x377000
  00a82254  ldr      x8, [x8, #0xb8]
  00a82258  str      q0, [x8]
  00a8225c  ldr      x8, [x19]
  00a82260  ldr      q0, [x9, #0x9f0]
  00a82264  ldp      x20, x19, [sp, #0x10]
  00a82268  ldr      x8, [x8, #0xb8]
  00a8226c  str      q0, [x8, #0x10]
  00a82270  ldr      x30, [sp], #0x20
  00a82274  ret
```

### start_float — `SoulStrengthenController$$start_float` (limit=140, offset=0x0)

> 0xA95F50..0xA9615C；四属性按钮 end/duration

```text
====================================================================================================
SoulStrengthenController$$start_float
  VA=0xa95f50  offset=0xa91f50
  void SoulStrengthenController__start_float (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a95f50  stp      x30, x21, [sp, #-0x20]!
  00a95f54  stp      x20, x19, [sp, #0x10]
  00a95f58  adrp     x20, #0x16d2000
  00a95f5c  adrp     x21, #0x15fb000
  00a95f60  ldrb     w8, [x20, #0xe48]
  00a95f64  ldr      x21, [x21, #0x318]
  00a95f68  mov      x19, x0
  00a95f6c  tbnz     w8, #0, #0xa95f84
  00a95f70  adrp     x0, #0x15fb000
  00a95f74  ldr      x0, [x0, #0x318]
  00a95f78  bl       #0x9954b0
  00a95f7c  mov      w8, #1
  00a95f80  strb     w8, [x20, #0xe48]
  00a95f84  ldr      x0, [x21]
  00a95f88  ldr      x20, [x19, #0x70]
  00a95f8c  ldr      w8, [x0, #0xe0]
  00a95f90  cbnz     w8, #0xa95f98
  00a95f94  bl       #0x9955dc
  00a95f98  mov      x0, x20
  00a95f9c  mov      x1, xzr
  00a95fa0  mov      x2, xzr
  00a95fa4  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a95fa8  tbz      w0, #0, #0xa95ff4
  00a95fac  ldr      x0, [x19, #0x70]
  00a95fb0  cbz      x0, #0xa96158
  00a95fb4  mov      x1, xzr
  00a95fb8  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a95fbc  adrp     x8, #0x376000
  00a95fc0  ldr      s3, [x8, #0xf2c]
  00a95fc4  mov      w8, #-0x3c3d0000
  00a95fc8  mov      w9, #0x43520000
  00a95fcc  mov      x1, x0
  00a95fd0  fmov     s2, wzr
  00a95fd4  fmov     s0, w8
  00a95fd8  fmov     s1, w9
  00a95fdc  mov      x0, x19
  00a95fe0  bl       #0xa96928        ; -> SoulStrengthenController$$float_loop
  00a95fe4  mov      x1, x0
  00a95fe8  mov      x0, x19
  00a95fec  mov      x2, xzr
  00a95ff0  bl       #0x1333968        ; -> UnityEngine.MonoBehaviour$$StartCoroutine
  00a95ff4  ldr      x0, [x21]
  00a95ff8  ldr      x20, [x19, #0x78]
  00a95ffc  ldr      w8, [x0, #0xe0]
  00a96000  cbnz     w8, #0xa96008
  00a96004  bl       #0x9955dc
  00a96008  mov      x0, x20
  00a9600c  mov      x1, xzr
  00a96010  mov      x2, xzr
  00a96014  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a96018  tbz      w0, #0, #0xa96064
  00a9601c  ldr      x0, [x19, #0x78]
  00a96020  cbz      x0, #0xa96158
  00a96024  mov      x1, xzr
  00a96028  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a9602c  adrp     x8, #0x377000
  00a96030  adrp     x9, #0x376000
  00a96034  ldr      s0, [x8, #0x34]
  00a96038  ldr      s3, [x9, #0xfdc]
  00a9603c  mov      w8, #0x43ff0000
  00a96040  mov      x1, x0
  00a96044  fmov     s2, wzr
  00a96048  fmov     s1, w8
  00a9604c  mov      x0, x19
  00a96050  bl       #0xa96928        ; -> SoulStrengthenController$$float_loop
  00a96054  mov      x1, x0
  00a96058  mov      x0, x19
  00a9605c  mov      x2, xzr
  00a96060  bl       #0x1333968        ; -> UnityEngine.MonoBehaviour$$StartCoroutine
  00a96064  ldr      x0, [x21]
  00a96068  ldr      x20, [x19, #0x80]
  00a9606c  ldr      w8, [x0, #0xe0]
  00a96070  cbnz     w8, #0xa96078
  00a96074  bl       #0x9955dc
  00a96078  mov      x0, x20
  00a9607c  mov      x1, xzr
  00a96080  mov      x2, xzr
  00a96084  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a96088  tbz      w0, #0, #0xa960d4
  00a9608c  ldr      x0, [x19, #0x80]
  00a96090  cbz      x0, #0xa96158
  00a96094  mov      x1, xzr
  00a96098  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a9609c  adrp     x8, #0x377000
  00a960a0  adrp     x9, #0x376000
  00a960a4  ldr      s0, [x8, #0xdc]
  00a960a8  ldr      s3, [x9, #0xf90]
  00a960ac  mov      w8, #0x43e10000
  00a960b0  mov      x1, x0
  00a960b4  fmov     s2, wzr
  00a960b8  fmov     s1, w8
  00a960bc  mov      x0, x19
  00a960c0  bl       #0xa96928        ; -> SoulStrengthenController$$float_loop
  00a960c4  mov      x1, x0
  00a960c8  mov      x0, x19
  00a960cc  mov      x2, xzr
  00a960d0  bl       #0x1333968        ; -> UnityEngine.MonoBehaviour$$StartCoroutine
  00a960d4  ldr      x0, [x21]
  00a960d8  ldr      x20, [x19, #0x88]
  00a960dc  ldr      w8, [x0, #0xe0]
  00a960e0  cbnz     w8, #0xa960e8
  00a960e4  bl       #0x9955dc
  00a960e8  mov      x0, x20
  00a960ec  mov      x1, xzr
  00a960f0  mov      x2, xzr
  00a960f4  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a960f8  tbz      w0, #0, #0xa9614c
  00a960fc  ldr      x0, [x19, #0x88]
  00a96100  cbz      x0, #0xa96158
  00a96104  mov      x1, xzr
  00a96108  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a9610c  adrp     x8, #0x376000
  00a96110  ldr      s3, [x8, #0xf24]
  00a96114  mov      w8, #0x43c30000
  00a96118  mov      w9, #0x43340000
  00a9611c  mov      x1, x0
  00a96120  fmov     s2, wzr
  00a96124  fmov     s0, w8
  00a96128  fmov     s1, w9
  00a9612c  mov      x0, x19
  00a96130  bl       #0xa96928        ; -> SoulStrengthenController$$float_loop
  00a96134  mov      x1, x0
  00a96138  mov      x0, x19
  00a9613c  ldp      x20, x19, [sp, #0x10]
  00a96140  mov      x2, xzr
  00a96144  ldp      x30, x21, [sp], #0x20
  00a96148  b        #0x1333968        ; -> UnityEngine.MonoBehaviour$$StartCoroutine
  00a9614c  ldp      x20, x19, [sp, #0x10]
  00a96150  ldp      x30, x21, [sp], #0x20
  00a96154  ret
```

### float_loop.MoveNext — `float_loop>d__54$$MoveNext` (limit=80, offset=0x0)

> 0xA98A48..0xA98B24；start→end→start 无限 ping-pong

```text
====================================================================================================
SoulStrengthenController.<float_loop>d__54$$MoveNext
  VA=0xa98a48  offset=0xa94a48
  bool SoulStrengthenController__float_loop_d__54__MoveNext (SoulStrengthenController__float_loop_d__54_o* __this, const MethodInfo* method);
  00a98a48  str      x30, [sp, #-0x20]!
  00a98a4c  stp      x20, x19, [sp, #0x10]
  00a98a50  ldr      w8, [x0, #0x10]
  00a98a54  ldr      x20, [x0, #0x28]
  00a98a58  mov      x19, x0
  00a98a5c  cmp      w8, #2
  00a98a60  b.eq     #0xa98a94
  00a98a64  cmp      w8, #1
  00a98a68  b.eq     #0xa98acc
  00a98a6c  cbnz     w8, #0xa98b10
  00a98a70  ldr      x0, [x19, #0x20]
  00a98a74  mov      w8, #-1
  00a98a78  str      w8, [x19, #0x10]
  00a98a7c  cbz      x0, #0xa98b20
  00a98a80  mov      x1, xzr
  00a98a84  bl       #0x1339c20        ; -> UnityEngine.Transform$$get_localPosition
  00a98a88  stp      s0, s1, [x19, #0x40]
  00a98a8c  str      s2, [x19, #0x48]
  00a98a90  b        #0xa98a9c        ; -> SoulStrengthenController.<float_loop>d__54$$MoveNext
  00a98a94  mov      w8, #-1
  00a98a98  str      w8, [x19, #0x10]
  00a98a9c  cbz      x20, #0xa98b20
  00a98aa0  ldp      s5, s6, [x19, #0x38]
  00a98aa4  ldp      s3, s4, [x19, #0x30]
  00a98aa8  ldp      s1, s2, [x19, #0x44]
  00a98aac  ldr      s0, [x19, #0x40]
  00a98ab0  ldr      x1, [x19, #0x20]
  00a98ab4  bl       #0xa96a00        ; -> SoulStrengthenController$$float_step
  00a98ab8  mov      x1, x0
  00a98abc  mov      x0, x19
  00a98ac0  str      x1, [x0, #0x18]!
  00a98ac4  mov      w20, #1
  00a98ac8  b        #0xa98b00        ; -> SoulStrengthenController.<float_loop>d__54$$MoveNext
  00a98acc  mov      w8, #-1
  00a98ad0  str      w8, [x19, #0x10]
  00a98ad4  cbz      x20, #0xa98b20
  00a98ad8  ldp      s4, s5, [x19, #0x44]
  00a98adc  ldp      s6, s3, [x19, #0x3c]
  00a98ae0  ldp      s1, s2, [x19, #0x34]
  00a98ae4  ldr      s0, [x19, #0x30]
  00a98ae8  ldr      x1, [x19, #0x20]
  00a98aec  bl       #0xa96a00        ; -> SoulStrengthenController$$float_step
  00a98af0  mov      x1, x0
  00a98af4  mov      x0, x19
  00a98af8  str      x1, [x0, #0x18]!
  00a98afc  mov      w20, #2
  00a98b00  bl       #0x99545c
  00a98b04  mov      w0, #1
  00a98b08  str      w20, [x19, #0x10]
  00a98b0c  b        #0xa98b14        ; -> SoulStrengthenController.<float_loop>d__54$$MoveNext
  00a98b10  mov      w0, wzr
  00a98b14  ldp      x20, x19, [sp, #0x10]
  00a98b18  ldr      x30, [sp], #0x20
  00a98b1c  ret
```

### float_step.MoveNext — `float_step>d__55$$MoveNext` (limit=80, offset=0x0)

> 0xA98B70..0xA98C6C；线性 from+(to-from)*clamp01(elapsed/duration)

```text
====================================================================================================
SoulStrengthenController.<float_step>d__55$$MoveNext
  VA=0xa98b70  offset=0xa94b70
  bool SoulStrengthenController__float_step_d__55__MoveNext (SoulStrengthenController__float_step_d__55_o* __this, const MethodInfo* method);
  00a98b70  str      d8, [sp, #-0x20]!
  00a98b74  stp      x30, x19, [sp, #0x10]
  00a98b78  ldr      w8, [x0, #0x10]
  00a98b7c  mov      x19, x0
  00a98b80  cmp      w8, #1
  00a98b84  b.eq     #0xa98ba0
  00a98b88  cbnz     w8, #0xa98c58
  00a98b8c  mov      w8, #-1
  00a98b90  str      wzr, [x19, #0x44]
  00a98b94  str      w8, [x19, #0x10]
  00a98b98  fmov     s8, wzr
  00a98b9c  b        #0xa98bac        ; -> SoulStrengthenController.<float_step>d__55$$MoveNext
  00a98ba0  ldr      s8, [x19, #0x44]
  00a98ba4  mov      w8, #-1
  00a98ba8  str      w8, [x19, #0x10]
  00a98bac  ldr      s0, [x19, #0x40]
  00a98bb0  fcmp     s8, s0
  00a98bb4  b.pl     #0xa98c40
  00a98bb8  mov      x0, xzr
  00a98bbc  bl       #0x13377bc        ; -> UnityEngine.Time$$get_unscaledDeltaTime
  00a98bc0  ldr      s1, [x19, #0x40]
  00a98bc4  fadd     s0, s8, s0
  00a98bc8  ldr      x0, [x19, #0x20]
  00a98bcc  fmov     s2, #1.00000000
  00a98bd0  str      s0, [x19, #0x44]
  00a98bd4  fdiv     s0, s0, s1
  00a98bd8  fmin     s1, s0, s2
  00a98bdc  fcmp     s0, #0.0
  00a98be0  fmov     s0, wzr
  00a98be4  fcsel    s1, s1, s0, pl
  00a98be8  cbz      x0, #0xa98c68
  00a98bec  ldr      d3, [x19, #0x28]
  00a98bf0  ldr      s2, [x19, #0x30]
  00a98bf4  ldr      s4, [x19, #0x3c]
  00a98bf8  ldur     d5, [x19, #0x34]
  00a98bfc  fmax     s0, s1, s0
  00a98c00  mov      x1, xzr
  00a98c04  fsub     s1, s4, s2
  00a98c08  fsub     v4.2s, v5.2s, v3.2s
  00a98c0c  fmul     s1, s0, s1
  00a98c10  fmul     v0.2s, v4.2s, v0.s[0]
  00a98c14  fadd     v0.2s, v3.2s, v0.2s
  00a98c18  fadd     s2, s2, s1
  00a98c1c  mov      s1, v0.s[1]
  00a98c20  bl       #0x1339cc0        ; -> UnityEngine.Transform$$set_localPosition
  00a98c24  str      xzr, [x19, #0x18]!
  00a98c28  mov      x0, x19
  00a98c2c  mov      x1, xzr
  00a98c30  bl       #0x99545c
  00a98c34  mov      w0, #1
  00a98c38  stur     w0, [x19, #-8]
  00a98c3c  b        #0xa98c5c        ; -> SoulStrengthenController.<float_step>d__55$$MoveNext
  00a98c40  ldr      x0, [x19, #0x20]
  00a98c44  cbz      x0, #0xa98c68
  00a98c48  ldp      s1, s2, [x19, #0x38]
  00a98c4c  ldr      s0, [x19, #0x34]
  00a98c50  mov      x1, xzr
  00a98c54  bl       #0x1339cc0        ; -> UnityEngine.Transform$$set_localPosition
  00a98c58  mov      w0, wzr
  00a98c5c  ldp      x30, x19, [sp, #0x10]
  00a98c60  ldr      d8, [sp], #0x20
  00a98c64  ret
```

### AwardExpBezierObj — `AwardExpBezierObj` (limit=200, offset=0x0)

> Start/random_curve/Update/bezier/.ctor

```text
====================================================================================================
AwardExpBezierObj$$Start
  VA=0xa7dd64  offset=0xa79d64
  void AwardExpBezierObj__Start (AwardExpBezierObj_o* __this, const MethodInfo* method);
  00a7dd64  stp      x30, x19, [sp, #-0x10]!
  00a7dd68  ldp      s0, s1, [x0, #0x2c]
  00a7dd6c  ldr      s2, [x0, #0x34]
  00a7dd70  mov      x19, x0
  00a7dd74  bl       #0xa7dd88        ; -> AwardExpBezierObj$$random_curve
  00a7dd78  stp      s0, s1, [x19, #0x48]
  00a7dd7c  str      s2, [x19, #0x50]
  00a7dd80  ldp      x30, x19, [sp], #0x10
  00a7dd84  ret      
====================================================================================================
AwardExpBezierObj$$random_curve
  VA=0xa7dd88  offset=0xa79d88
  UnityEngine_Vector3_o AwardExpBezierObj__random_curve (UnityEngine_Vector3_o center, const MethodInfo* method);
  00a7dd88  str      d12, [sp, #-0x30]!
  00a7dd8c  stp      d11, d10, [sp, #8]
  00a7dd90  stp      d9, d8, [sp, #0x18]
  00a7dd94  str      x30, [sp, #0x28]
  00a7dd98  mov      x0, xzr
  00a7dd9c  mov      v8.16b, v2.16b
  00a7dda0  mov      v9.16b, v1.16b
  00a7dda4  mov      v10.16b, v0.16b
  00a7dda8  bl       #0x1319538        ; -> UnityEngine.Screen$$get_width
  00a7ddac  scvtf    s0, w0
  00a7ddb0  fmov     s1, #0.75000000
  00a7ddb4  mov      x0, xzr
  00a7ddb8  fmul     s11, s0, s1
  00a7ddbc  bl       #0x1319560        ; -> UnityEngine.Screen$$get_height
  00a7ddc0  scvtf    s1, w0
  00a7ddc4  fmov     s2, #0.12500000
  00a7ddc8  fsub     s0, s10, s11
  00a7ddcc  fmul     s12, s1, s2
  00a7ddd0  fadd     s1, s10, s11
  00a7ddd4  mov      x0, xzr
  00a7ddd8  bl       #0x132e64c        ; -> UnityEngine.Random$$Range
  00a7dddc  mov      v10.16b, v0.16b
  00a7dde0  fadd     s1, s9, s12
  00a7dde4  mov      v0.16b, v9.16b
  00a7dde8  mov      x0, xzr
  00a7ddec  bl       #0x132e64c        ; -> UnityEngine.Random$$Range
  00a7ddf0  mov      v1.16b, v0.16b
  00a7ddf4  mov      v0.16b, v10.16b
  00a7ddf8  mov      v2.16b, v8.16b
  00a7ddfc  ldr      x30, [sp, #0x28]
  00a7de00  ldp      d9, d8, [sp, #0x18]
  00a7de04  ldp      d11, d10, [sp, #8]
  00a7de08  ldr      d12, [sp], #0x30
  00a7de0c  ret      
====================================================================================================
AwardExpBezierObj$$Update
  VA=0xa7de10  offset=0xa79e10
  void AwardExpBezierObj__Update (AwardExpBezierObj_o* __this, const MethodInfo* method);
  00a7de10  sub      sp, sp, #0x50
  00a7de14  stp      d9, d8, [sp, #0x20]
  00a7de18  str      x30, [sp, #0x30]
  00a7de1c  stp      x20, x19, [sp, #0x40]
  00a7de20  adrp     x20, #0x16d2000
  00a7de24  ldrb     w8, [x20, #0xda3]
  00a7de28  mov      x19, x0
  00a7de2c  tbnz     w8, #0, #0xa7de44
  00a7de30  adrp     x0, #0x15fb000
  00a7de34  ldr      x0, [x0, #0x318]
  00a7de38  bl       #0x9954b0
  00a7de3c  mov      w8, #1
  00a7de40  strb     w8, [x20, #0xda3]
  00a7de44  ldr      s8, [x19, #0x54]
  00a7de48  mov      x0, xzr
  00a7de4c  bl       #0x13377bc        ; -> UnityEngine.Time$$get_unscaledDeltaTime
  00a7de50  ldr      s1, [x19, #0x44]
  00a7de54  fadd     s0, s8, s0
  00a7de58  fmov     s8, #1.00000000
  00a7de5c  str      s0, [x19, #0x54]
  00a7de60  fdiv     s0, s0, s1
  00a7de64  fmin     s1, s0, s8
  00a7de68  fcmp     s0, #0.0
  00a7de6c  fmov     s0, wzr
  00a7de70  mov      x0, x19
  00a7de74  mov      x1, xzr
  00a7de78  fcsel    s9, s1, s0, pl
  00a7de7c  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a7de80  ldp      s0, s1, [x19, #0x20]
  00a7de84  ldr      s2, [x19, #0x28]
  00a7de88  ldp      s3, s4, [x19, #0x48]
  00a7de8c  ldr      s5, [x19, #0x50]
  00a7de90  ldr      x8, [x19, #0x38]
  00a7de94  ldr      s6, [x19, #0x40]
  00a7de98  mov      x20, x0
  00a7de9c  str      s9, [sp, #0x10]
  00a7dea0  str      x8, [sp]
  00a7dea4  str      s6, [sp, #8]
  00a7dea8  bl       #0xa7df24        ; -> AwardExpBezierObj$$bezier
  00a7deac  cbz      x20, #0xa7df20
  00a7deb0  mov      x0, x20
  00a7deb4  mov      x1, xzr
  00a7deb8  bl       #0x1339cc0        ; -> UnityEngine.Transform$$set_localPosition
  00a7debc  fcmp     s9, s8
  00a7dec0  b.ge     #0xa7ded8
  00a7dec4  ldp      x20, x19, [sp, #0x40]
  00a7dec8  ldr      x30, [sp, #0x30]
  00a7decc  ldp      d9, d8, [sp, #0x20]
  00a7ded0  add      sp, sp, #0x50
  00a7ded4  ret      
====================================================================================================
AwardExpBezierObj$$bezier
  VA=0xa7df24  offset=0xa79f24
  UnityEngine_Vector3_o AwardExpBezierObj__bezier (UnityEngine_Vector3_o a, UnityEngine_Vector3_o b, UnityEngine_Vector3_o c, float t, const MethodInfo* method);
  00a7df24  ldr      s7, [sp, #0x10]
  00a7df28  ldp      s16, s6, [sp, #4]
  00a7df2c  ldr      s17, [sp]
  00a7df30  fmov     s18, #1.00000000
  00a7df34  fsub     s18, s18, s7
  00a7df38  fmul     s19, s7, s7
  00a7df3c  fmul     s17, s17, s19
  00a7df40  fmul     s16, s16, s19
  00a7df44  fmul     s6, s6, s19
  00a7df48  fmul     s19, s18, s18
  00a7df4c  fadd     s18, s18, s18
  00a7df50  fmul     s7, s18, s7
  00a7df54  fmul     s0, s0, s19
  00a7df58  fmul     s1, s1, s19
  00a7df5c  fmul     s2, s2, s19
  00a7df60  fmul     s3, s3, s7
  00a7df64  fmul     s4, s4, s7
  00a7df68  fmul     s5, s5, s7
  00a7df6c  fadd     s0, s0, s3
  00a7df70  fadd     s1, s1, s4
  00a7df74  fadd     s2, s2, s5
  00a7df78  fadd     s0, s17, s0
  00a7df7c  fadd     s1, s16, s1
  00a7df80  fadd     s2, s6, s2
  00a7df84  ret      
====================================================================================================
AwardExpBezierObj$$.ctor
  VA=0xa7df88  offset=0xa79f88
  void AwardExpBezierObj___ctor (AwardExpBezierObj_o* __this, const MethodInfo* method);
  00a7df88  mov      w8, #0x40400000
  00a7df8c  mov      x1, xzr
  00a7df90  str      w8, [x0, #0x44]
  00a7df94  b        #0x1333e9c        ; -> UnityEngine.MonoBehaviour$$.ctor
  00a7df98  stp      x30, x19, [sp, #-0x10]!
  00a7df9c  mov      x1, xzr
  00a7dfa0  mov      x19, x0
  00a7dfa4  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a7dfa8  cbz      x0, #0xa7dfc4
  00a7dfac  mov      x1, xzr
  00a7dfb0  bl       #0x133a104        ; -> UnityEngine.Transform$$get_localScale
  00a7dfb4  stp      s0, s1, [x19, #0x28]
  00a7dfb8  str      s2, [x19, #0x30]
  00a7dfbc  ldp      x30, x19, [sp], #0x10
  00a7dfc0  ret
```

### AwardExpBezierObj.Update.tail — `AwardExpBezierObj$$Update` (limit=20, offset=0xc8)

> t>=1 → Destroy(gameObject)

```text
====================================================================================================
AwardExpBezierObj$$Update
  VA=0xa7ded8  offset=0xa79ed8
  void AwardExpBezierObj__Update (AwardExpBezierObj_o* __this, const MethodInfo* method);
  00a7ded8  mov      x0, x19
  00a7dedc  mov      x1, xzr
  00a7dee0  bl       #0x13302b0        ; -> UnityEngine.Component$$get_gameObject
  00a7dee4  adrp     x8, #0x15fb000
  00a7dee8  ldr      x8, [x8, #0x318]
  00a7deec  mov      x19, x0
  00a7def0  ldr      x8, [x8]
  00a7def4  ldr      w9, [x8, #0xe0]
  00a7def8  cbnz     w9, #0xa7df04
  00a7defc  mov      x0, x8
  00a7df00  bl       #0x9955dc
  00a7df04  mov      x0, x19
  00a7df08  ldp      x20, x19, [sp, #0x40]
  00a7df0c  ldr      x30, [sp, #0x30]
  00a7df10  ldp      d9, d8, [sp, #0x20]
  00a7df14  mov      x1, xzr
  00a7df18  add      sp, sp, #0x50
  00a7df1c  b        #0x13362dc        ; -> UnityEngine.Object$$Destroy
  00a7df20  bl       #0x995700
  00a7df24  ldr      s7, [sp, #0x10]
```

### AwardPulse.Awake — `AwardPulse$$Awake` (limit=12, offset=0x0)

> 记录 base_scale

```text
====================================================================================================
AwardPulse$$Awake
  VA=0xa7df98  offset=0xa79f98
  void AwardPulse__Awake (AwardPulse_o* __this, const MethodInfo* method);
  00a7df98  stp      x30, x19, [sp, #-0x10]!
  00a7df9c  mov      x1, xzr
  00a7dfa0  mov      x19, x0
  00a7dfa4  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a7dfa8  cbz      x0, #0xa7dfc4
  00a7dfac  mov      x1, xzr
  00a7dfb0  bl       #0x133a104        ; -> UnityEngine.Transform$$get_localScale
  00a7dfb4  stp      s0, s1, [x19, #0x28]
  00a7dfb8  str      s2, [x19, #0x30]
  00a7dfbc  ldp      x30, x19, [sp], #0x10
  00a7dfc0  ret
```

### AwardPulse.Update — `AwardPulse$$Update` (limit=36, offset=0x0)

> scale = base * (1 + 0.08*(0.5*sin(2πt/0.7)+0.5))

```text
====================================================================================================
AwardPulse$$Update
  VA=0xa7dfc8  offset=0xa79fc8
  void AwardPulse__Update (AwardPulse_o* __this, const MethodInfo* method);
  00a7dfc8  str      d8, [sp, #-0x20]!
  00a7dfcc  stp      x30, x19, [sp, #0x10]
  00a7dfd0  ldr      s8, [x0, #0x34]
  00a7dfd4  mov      x19, x0
  00a7dfd8  mov      x0, xzr
  00a7dfdc  bl       #0x13377bc        ; -> UnityEngine.Time$$get_unscaledDeltaTime
  00a7dfe0  ldr      s1, [x19, #0x24]
  00a7dfe4  adrp     x8, #0x376000
  00a7dfe8  ldr      s2, [x8, #0xeac]
  00a7dfec  fadd     s0, s8, s0
  00a7dff0  str      s0, [x19, #0x34]
  00a7dff4  fdiv     s0, s0, s1
  00a7dff8  fmul     s0, s0, s2
  00a7dffc  fadd     s0, s0, s0
  00a7e000  bl       #0x1538480        ; -> System.__Il2CppComDelegate$$Finalize
  00a7e004  mov      x0, x19
  00a7e008  mov      x1, xzr
  00a7e00c  mov      v8.16b, v0.16b
  00a7e010  bl       #0x1330274        ; -> UnityEngine.Component$$get_transform
  00a7e014  cbz      x0, #0xa7e058
  00a7e018  ldr      s1, [x19, #0x20]
  00a7e01c  fmov     s0, #0.50000000
  00a7e020  fmul     s4, s8, s0
  00a7e024  fadd     s0, s4, s0
  00a7e028  fmul     s0, s1, s0
  00a7e02c  ldp      s1, s3, [x19, #0x2c]
  00a7e030  ldr      s4, [x19, #0x28]
  00a7e034  ldp      x30, x19, [sp, #0x10]
  00a7e038  fmov     s2, #1.00000000
  00a7e03c  fadd     s0, s0, s2
  00a7e040  fmul     s2, s0, s3
  00a7e044  fmul     s1, s0, s1
  00a7e048  fmul     s0, s0, s4
  00a7e04c  mov      x1, xzr
  00a7e050  ldr      d8, [sp], #0x20
  00a7e054  b        #0x133a1a4        ; -> UnityEngine.Transform$$set_localScale
```

### fix_award_visuals — `SoulStrengthenController$$fix_award_visuals` (limit=62, offset=0x0)

> 隐藏 FlyTemplate/Text（本场景 no-op）；AwardWhite/Gold 标签修正

```text
====================================================================================================
SoulStrengthenController$$fix_award_visuals
  VA=0xa95e58  offset=0xa91e58
  void SoulStrengthenController__fix_award_visuals (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a95e58  stp      x30, x21, [sp, #-0x20]!
  00a95e5c  stp      x20, x19, [sp, #0x10]
  00a95e60  adrp     x20, #0x16d2000
  00a95e64  adrp     x21, #0x15fb000
  00a95e68  ldrb     w8, [x20, #0xe46]
  00a95e6c  ldr      x21, [x21, #0x318]
  00a95e70  mov      x19, x0
  00a95e74  tbnz     w8, #0, #0xa95e98
  00a95e78  adrp     x0, #0x15fb000
  00a95e7c  ldr      x0, [x0, #0x318]
  00a95e80  bl       #0x9954b0
  00a95e84  adrp     x0, #0x15fb000
  00a95e88  ldr      x0, [x0, #0xda0]
  00a95e8c  bl       #0x9954b0
  00a95e90  mov      w8, #1
  00a95e94  strb     w8, [x20, #0xe46]
  00a95e98  ldr      x0, [x21]
  00a95e9c  ldr      x20, [x19, #0x100]
  00a95ea0  ldr      w8, [x0, #0xe0]
  00a95ea4  cbnz     w8, #0xa95eac
  00a95ea8  bl       #0x9955dc
  00a95eac  mov      x0, x20
  00a95eb0  mov      x1, xzr
  00a95eb4  mov      x2, xzr
  00a95eb8  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a95ebc  tbz      w0, #0, #0xa95f34
  00a95ec0  ldr      x0, [x19, #0x100]
  00a95ec4  cbz      x0, #0xa95f4c
  00a95ec8  mov      x1, xzr
  00a95ecc  bl       #0x13329b8        ; -> UnityEngine.GameObject$$get_transform
  00a95ed0  cbz      x0, #0xa95f4c
  00a95ed4  adrp     x8, #0x15fb000
  00a95ed8  ldr      x8, [x8, #0xda0]
  00a95edc  mov      x2, xzr
  00a95ee0  ldr      x1, [x8]
  00a95ee4  bl       #0x133ab04        ; -> UnityEngine.Transform$$Find
  00a95ee8  ldr      x8, [x21]
  00a95eec  mov      x20, x0
  00a95ef0  ldr      w9, [x8, #0xe0]
  00a95ef4  cbnz     w9, #0xa95f00
  00a95ef8  mov      x0, x8
  00a95efc  bl       #0x9955dc
  00a95f00  mov      x0, x20
  00a95f04  mov      x1, xzr
  00a95f08  mov      x2, xzr
  00a95f0c  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a95f10  tbz      w0, #0, #0xa95f34
  00a95f14  cbz      x20, #0xa95f4c
  00a95f18  mov      x0, x20
  00a95f1c  mov      x1, xzr
  00a95f20  bl       #0x13302b0        ; -> UnityEngine.Component$$get_gameObject
  00a95f24  cbz      x0, #0xa95f4c
  00a95f28  mov      w1, wzr
  00a95f2c  mov      x2, xzr
  00a95f30  bl       #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a95f34  ldr      x0, [x19, #0xb8]
  00a95f38  bl       #0xa96744        ; -> SoulStrengthenController$$fix_award_label
  00a95f3c  ldr      x0, [x19, #0xc0]
  00a95f40  ldp      x20, x19, [sp, #0x10]
  00a95f44  ldp      x30, x21, [sp], #0x20
  00a95f48  b        #0xa96744        ; -> SoulStrengthenController$$fix_award_label
  00a95f4c  bl       #0x995700
```

### fix_award_label — `SoulStrengthenController$$fix_award_label` (limit=125, offset=0x0)

> Text fontSize=42/黑/180x60/(0,15)

```text
====================================================================================================
SoulStrengthenController$$fix_award_label
  VA=0xa96744  offset=0xa92744
  void SoulStrengthenController__fix_award_label (UnityEngine_GameObject_o* _template, const MethodInfo* method);
  00a96744  stp      x30, x21, [sp, #-0x20]!
  00a96748  stp      x20, x19, [sp, #0x10]
  00a9674c  adrp     x20, #0x16d2000
  00a96750  adrp     x21, #0x15fb000
  00a96754  ldrb     w8, [x20, #0xe47]
  00a96758  ldr      x21, [x21, #0x318]
  00a9675c  mov      x19, x0
  00a96760  tbnz     w8, #0, #0xa9679c
  00a96764  adrp     x0, #0x15fb000
  00a96768  ldr      x0, [x0, #0xd68]
  00a9676c  bl       #0x9954b0
  00a96770  adrp     x0, #0x15fb000
  00a96774  ldr      x0, [x0, #0xd60]
  00a96778  bl       #0x9954b0
  00a9677c  adrp     x0, #0x15fb000
  00a96780  ldr      x0, [x0, #0x318]
  00a96784  bl       #0x9954b0
  00a96788  adrp     x0, #0x15fb000
  00a9678c  ldr      x0, [x0, #0xda0]
  00a96790  bl       #0x9954b0
  00a96794  mov      w8, #1
  00a96798  strb     w8, [x20, #0xe47]
  00a9679c  ldr      x0, [x21]
  00a967a0  ldr      w8, [x0, #0xe0]
  00a967a4  cbnz     w8, #0xa967ac
  00a967a8  bl       #0x9955dc
  00a967ac  mov      x0, x19
  00a967b0  mov      x1, xzr
  00a967b4  mov      x2, xzr
  00a967b8  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a967bc  tbnz     w0, #0, #0xa96918
  00a967c0  cbz      x19, #0xa96924
  00a967c4  mov      x0, x19
  00a967c8  mov      x1, xzr
  00a967cc  bl       #0x13329b8        ; -> UnityEngine.GameObject$$get_transform
  00a967d0  cbz      x0, #0xa96924
  00a967d4  adrp     x8, #0x15fb000
  00a967d8  ldr      x8, [x8, #0xda0]
  00a967dc  mov      x2, xzr
  00a967e0  ldr      x1, [x8]
  00a967e4  bl       #0x133ab04        ; -> UnityEngine.Transform$$Find
  00a967e8  ldr      x8, [x21]
  00a967ec  mov      x19, x0
  00a967f0  ldr      w9, [x8, #0xe0]
  00a967f4  cbnz     w9, #0xa96800
  00a967f8  mov      x0, x8
  00a967fc  bl       #0x9955dc
  00a96800  mov      x0, x19
  00a96804  mov      x1, xzr
  00a96808  mov      x2, xzr
  00a9680c  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a96810  tbnz     w0, #0, #0xa96918
  00a96814  cbz      x19, #0xa96924
  00a96818  mov      x0, x19
  00a9681c  mov      x1, xzr
  00a96820  bl       #0x133aa30        ; -> UnityEngine.Transform$$SetAsLastSibling
  00a96824  adrp     x8, #0x15fb000
  00a96828  ldr      x8, [x8, #0xd60]
  00a9682c  mov      x0, x19
  00a96830  ldr      x1, [x8]
  00a96834  bl       #0xba1ff4        ; -> UnityEngine.Component$$GetComponent<object>
  00a96838  ldr      x8, [x21]
  00a9683c  mov      x20, x0
  00a96840  ldr      w9, [x8, #0xe0]
  00a96844  cbnz     w9, #0xa96850
  00a96848  mov      x0, x8
  00a9684c  bl       #0x9955dc
  00a96850  mov      x0, x20
  00a96854  mov      x1, xzr
  00a96858  mov      x2, xzr
  00a9685c  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a96860  tbz      w0, #0, #0xa9689c
  00a96864  cbz      x20, #0xa96924
  00a96868  mov      w1, #0x2a
  00a9686c  mov      x0, x20
  00a96870  mov      x2, xzr
  00a96874  bl       #0x1521e64        ; -> UnityEngine.UI.Text$$set_fontSize
  00a96878  ldr      x8, [x20]
  00a9687c  fmov     s0, wzr
  00a96880  fmov     s1, wzr
  00a96884  fmov     s2, wzr
  00a96888  ldr      x9, [x8, #0x2a8]
  00a9688c  ldr      x1, [x8, #0x2b0]
  00a96890  fmov     s3, #1.00000000
  00a96894  mov      x0, x20
  00a96898  blr      x9
  00a9689c  adrp     x8, #0x15fb000
  00a968a0  ldr      x8, [x8, #0xd68]
  00a968a4  mov      x0, x19
  00a968a8  ldr      x1, [x8]
  00a968ac  bl       #0xba1ff4        ; -> UnityEngine.Component$$GetComponent<object>
  00a968b0  ldr      x8, [x21]
  00a968b4  mov      x19, x0
  00a968b8  ldr      w9, [x8, #0xe0]
  00a968bc  cbnz     w9, #0xa968c8
  00a968c0  mov      x0, x8
  00a968c4  bl       #0x9955dc
  00a968c8  mov      x0, x19
  00a968cc  mov      x1, xzr
  00a968d0  mov      x2, xzr
  00a968d4  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a968d8  tbz      w0, #0, #0xa96918
  00a968dc  cbz      x19, #0xa96924
  00a968e0  mov      w8, #0x43340000
  00a968e4  mov      w9, #0x42700000
  00a968e8  fmov     s0, w8
  00a968ec  fmov     s1, w9
  00a968f0  mov      x0, x19
  00a968f4  mov      x1, xzr
  00a968f8  bl       #0x1339124        ; -> UnityEngine.RectTransform$$set_sizeDelta
  00a968fc  mov      x0, x19
  00a96900  ldp      x20, x19, [sp, #0x10]
  00a96904  fmov     s0, wzr
  00a96908  fmov     s1, #15.00000000
  00a9690c  mov      x1, xzr
  00a96910  ldp      x30, x21, [sp], #0x20
  00a96914  b        #0x1339008        ; -> UnityEngine.RectTransform$$set_anchoredPosition
  00a96918  ldp      x20, x19, [sp, #0x10]
  00a9691c  ldp      x30, x21, [sp], #0x20
  00a96920  ret
```

### upgrade_once — `SoulStrengthenController$$upgrade_once` (limit=100, offset=0x0)

> onPress==0 才 play_absorb；play_fly 每次

```text
====================================================================================================
SoulStrengthenController$$upgrade_once
  VA=0xa972a4  offset=0xa932a4
  void SoulStrengthenController__upgrade_once (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a972a4  str      x30, [sp, #-0x20]!
  00a972a8  stp      x20, x19, [sp, #0x10]
  00a972ac  adrp     x20, #0x16d2000
  00a972b0  ldrb     w8, [x20, #0xe54]
  00a972b4  mov      x19, x0
  00a972b8  tbnz     w8, #0, #0xa972d0
  00a972bc  adrp     x0, #0x15fb000
  00a972c0  ldr      x0, [x0, #0x318]
  00a972c4  bl       #0x9954b0
  00a972c8  mov      w8, #1
  00a972cc  strb     w8, [x20, #0xe54]
  00a972d0  ldr      x8, [x19, #0x128]
  00a972d4  cbz      x8, #0xa973d8
  00a972d8  ldr      w8, [x8, #0x24]
  00a972dc  cmp      w8, #1
  00a972e0  b.lt     #0xa973d8
  00a972e4  adrp     x8, #0x15fb000
  00a972e8  ldr      x8, [x8, #0x318]
  00a972ec  ldr      x20, [x19, #0x68]
  00a972f0  ldr      x0, [x8]
  00a972f4  ldr      w8, [x0, #0xe0]
  00a972f8  cbnz     w8, #0xa97300
  00a972fc  bl       #0x9955dc
  00a97300  mov      x0, x20
  00a97304  mov      x1, xzr
  00a97308  mov      x2, xzr
  00a9730c  bl       #0x13332b4        ; -> UnityEngine.Object$$op_Equality
  00a97310  tbnz     w0, #0, #0xa97324
  00a97314  ldr      x8, [x19, #0x68]
  00a97318  cbz      x8, #0xa973e4
  00a9731c  ldrb     w8, [x8, #0x24]
  00a97320  cbnz     w8, #0xa9732c
  00a97324  mov      x0, x19
  00a97328  bl       #0xa96ae0        ; -> SoulStrengthenController$$play_absorb
  00a9732c  ldrsw    x8, [x19, #0x130]
  00a97330  mov      w10, #0x851f
  00a97334  movk     w10, #0x51eb, lsl #16
  00a97338  ldr      x9, [x19, #0x128]
  00a9733c  mul      x10, x8, x10
  00a97340  lsr      x11, x10, #0x3f
  00a97344  asr      x10, x10, #0x25
  00a97348  add      w10, w10, w11
  00a9734c  cmp      w8, #0x63
  00a97350  csinc    w10, w10, wzr, gt
  00a97354  cbz      x9, #0xa973e4
  00a97358  ldp      w11, w12, [x9, #0x24]
  00a9735c  cmp      w10, w11
  00a97360  csel     w10, w10, w11, lt
  00a97364  sub      w11, w11, w10
  00a97368  add      w10, w10, w12
  00a9736c  cmp      w10, w8
  00a97370  stp      w11, w10, [x9, #0x24]
  00a97374  b.lt     #0xa973b4
  00a97378  ldr      w11, [x9, #0x20]
  00a9737c  ldr      w12, [x9, #0x2c]
  00a97380  add      w13, w11, w11, lsl #2
  00a97384  add      w13, w13, #8
  00a97388  add      w11, w11, #1
  00a9738c  sub      w10, w10, w8
  00a97390  mul      w8, w13, w11
  00a97394  add      w8, w8, #0x64
  00a97398  add      w12, w12, #1
  00a9739c  cmp      w10, w8
  00a973a0  add      w13, w13, #5
  00a973a4  b.ge     #0xa97388
  00a973a8  str      w11, [x9, #0x20]
  00a973ac  stp      w10, w12, [x9, #0x28]
  00a973b0  str      w8, [x19, #0x130]
  00a973b4  mov      x0, x19
  00a973b8  bl       #0xa96d60        ; -> SoulStrengthenController$$play_fly
  00a973bc  ldr      x0, [x19, #0x128]
  00a973c0  mov      x1, xzr
  00a973c4  bl       #0xa7c6a0        ; -> PlayerDataStore$$save
  00a973c8  mov      x0, x19
  00a973cc  ldp      x20, x19, [sp, #0x10]
  00a973d0  ldr      x30, [sp], #0x20
  00a973d4  b        #0xa9615c        ; -> SoulStrengthenController$$render
  00a973d8  ldp      x20, x19, [sp, #0x10]
  00a973dc  ldr      x30, [sp], #0x20
  00a973e0  ret
```

### OnEnable — `SoulStrengthenController$$OnEnable` (limit=58, offset=0x0)

> fix_award_visuals → start_float → render

```text
====================================================================================================
SoulStrengthenController$$OnEnable
  VA=0xa95d5c  offset=0xa91d5c
  void SoulStrengthenController__OnEnable (SoulStrengthenController_o* __this, const MethodInfo* method);
  00a95d5c  str      x30, [sp, #-0x20]!
  00a95d60  stp      x20, x19, [sp, #0x10]
  00a95d64  adrp     x20, #0x16d2000
  00a95d68  ldrb     w8, [x20, #0xe44]
  00a95d6c  mov      x19, x0
  00a95d70  tbnz     w8, #0, #0xa95d88
  00a95d74  adrp     x0, #0x15fb000
  00a95d78  ldr      x0, [x0, #0x318]
  00a95d7c  bl       #0x9954b0
  00a95d80  mov      w8, #1
  00a95d84  strb     w8, [x20, #0xe44]
  00a95d88  mov      w0, wzr
  00a95d8c  mov      x1, xzr
  00a95d90  bl       #0xa7c438        ; -> PlayerDataStore$$load
  00a95d94  mov      x1, x0
  00a95d98  add      x0, x19, #0x128
  00a95d9c  str      x1, [x19, #0x128]
  00a95da0  bl       #0x99545c
  00a95da4  ldr      x0, [x19, #0x128]
  00a95da8  mov      x1, xzr
  00a95dac  bl       #0xa7c90c        ; -> PlayerDataStore$$refresh_daily_reset
  00a95db0  ldr      x8, [x19, #0x128]
  00a95db4  cbz      x8, #0xa95e40
  00a95db8  ldr      w8, [x8, #0x20]
  00a95dbc  adrp     x9, #0x15fb000
  00a95dc0  ldr      x9, [x9, #0x318]
  00a95dc4  mov      x10, #0x40400000
  00a95dc8  add      w11, w8, w8, lsl #2
  00a95dcc  add      w11, w11, #3
  00a95dd0  mul      w8, w11, w8
  00a95dd4  movk     x10, #1, lsl #32
  00a95dd8  add      w8, w8, #0x64
  00a95ddc  str      w8, [x19, #0x130]
  00a95de0  str      x10, [x19, #0x140]
  00a95de4  ldr      x0, [x9]
  00a95de8  ldr      x20, [x19, #0xb0]
  00a95dec  ldr      w8, [x0, #0xe0]
  00a95df0  cbnz     w8, #0xa95df8
  00a95df4  bl       #0x9955dc
  00a95df8  mov      x0, x20
  00a95dfc  mov      x1, xzr
  00a95e00  mov      x2, xzr
  00a95e04  bl       #0x133286c        ; -> UnityEngine.Object$$op_Inequality
  00a95e08  tbz      w0, #0, #0xa95e20
  00a95e0c  ldr      x0, [x19, #0xb0]
  00a95e10  cbz      x0, #0xa95e40
  00a95e14  ldrb     w1, [x19, #0x120]
  00a95e18  mov      x2, xzr
  00a95e1c  bl       #0x1332a74        ; -> UnityEngine.GameObject$$SetActive
  00a95e20  mov      x0, x19
  00a95e24  bl       #0xa95e58        ; -> SoulStrengthenController$$fix_award_visuals
  00a95e28  mov      x0, x19
  00a95e2c  bl       #0xa95f50        ; -> SoulStrengthenController$$start_float
  00a95e30  mov      x0, x19
  00a95e34  ldp      x20, x19, [sp, #0x10]
  00a95e38  ldr      x30, [sp], #0x20
  00a95e3c  b        #0xa9615c        ; -> SoulStrengthenController$$render
  00a95e40  bl       #0x995700
```

