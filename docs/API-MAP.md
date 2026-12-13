# 业务类 API 地图（来自 dump.cs，无方法体）

共 434 个类型。RVA 用于在 native 层定位函数。

## `AudioManager` (TypeDefIndex 3694)

**字段**

- `public static AudioManager Instance; // 0x0`
- `private AudioSource bgm_source; // 0x20`
- `private AudioSource sfx_source; // 0x28`
- `private string current_bgm; // 0x30`
- `private bool muted; // 0x38`

**方法**

- `private static void bootstrap() { }`
- `public static AudioManager ensure() { }`
- `private void Awake() { }`
- `public bool get_is_muted() { }`
- `public void set_muted(bool value) { }`
- `private void Start() { }`
- `public void play_menu() { }`
- `public void play_world(int world) { }`
- `public void play_bgm(string clip_name) { }`
- `public void stop_bgm() { }`
- `public void play_sfx(string clip_name) { }`
- `public void click() { }`
- `public void back() { }`
- `public void level_up() { }`
- `public void property_up() { }`

## `event_database` (TypeDefIndex 3695)

**字段**

- `private readonly List<event_record> all; // 0x10`
- `private readonly Dictionary<int, event_record> by_id; // 0x18`
- `private readonly HashSet<int> consumed; // 0x20`

**方法**

- `public event_record get_life_root() { }`
- `private void set_life_root(event_record value) { }`
- `public int get_world_id() { }`
- `private void set_world_id(int value) { }`
- `public int get_max_year() { }`
- `private void set_max_year(int value) { }`
- `public int get_count() { }`
- `public List<event_record> get_all_events() { }`
- `public int get_life_root_id() { }`
- `public bool load_from_file(string path, int root_id = 0) { }`
- `public bool load_from_text(string raw, int root_id = 0) { }`
- `private void find_life_root(int root_id) { }`
- `public event_record get(int id) { }`
- `public void consume(event_record record) { }`
- `public bool is_available(event_record record) { }`
- `public event_record choice_target(event_record source, bool yes) { }`
- `public event_record pick_jump_target(event_record source, game_state state, Random rng) { }`
- `public event_record pick_father_event(int year, game_state state, Random rng) { }`
- `private static bool branch_year_ok(event_record record, int year, Random rng) { }`
- `private static event_record pick_weighted(List<event_record> candidates, long total, Random rng) { }`

## `event_record` (TypeDefIndex 3696)

**字段**

- `public string id; // 0x10`
- `public string pid; // 0x18`
- `public string years; // 0x20`
- `public string branchyears; // 0x28`
- `public string number; // 0x30`
- `public string weight; // 0x38`
- `public string content; // 0x40`
- `public string author; // 0x48`
- `public string like; // 0x50`
- `public string dislike; // 0x58`
- `public string yes; // 0x60`
- `public string no; // 0x68`
- `public string jump; // 0x70`
- `public string ismain; // 0x78`
- `public string type; // 0x80`
- `public string site; // 0x88`
- `public string issite; // 0x90`
- `public string profession; // 0x98`
- `public string isprofession; // 0xA0`
- `public string talent_id; // 0xA8`
- `public string istalent_id; // 0xB0`
- `public string deltalent; // 0xB8`
- `public string str; // 0xC0`
- `public string wit; // 0xC8`
- `public string mag; // 0xD0`
- `public string fam; // 0xD8`
- `public string phy; // 0xE0`
- `public string lick; // 0xE8`
- `public string agi; // 0xF0`
- `public string charm; // 0xF8`
- `public string isstr; // 0x100`
- `public string lessstr; // 0x108`
- `public string iswit; // 0x110`
- `public string lesswit; // 0x118`
- `public string ismag; // 0x120`
- `public string lessmag; // 0x128`
- `public string isfam; // 0x130`
- `public string lessfam; // 0x138`
- `public string isphy; // 0x140`
- `public string lessphy; // 0x148`
- `public string islick; // 0x150`
- `public string lesslick; // 0x158`
- `public string isagi; // 0x160`
- `public string lessagi; // 0x168`
- `public string ischarm; // 0x170`
- `public string lesscharm; // 0x178`

**方法**

- `public int get_id_int() { }`
- `public int get_pid_int() { }`
- `public int get_years_int() { }`
- `public int get_number_int() { }`
- `public int get_weight_int() { }`
- `public int get_ismain_int() { }`
- `public bool get_is_hidden_main() { }`
- `public bool get_is_one_shot() { }`
- `public int get_type_int() { }`
- `public int get_profession_int() { }`
- `public int get_isprofession_int() { }`
- `public int get_site_int() { }`
- `public int get_issite_int() { }`
- `public int get_talent_id_int() { }`
- `public int get_istalent_id_int() { }`
- `public int get_deltalent_int() { }`
- `public int get_like_int() { }`
- `public int get_dislike_int() { }`
- `public bool get_has_choice() { }`
- `public bool get_has_jump() { }`
- `public bool get_is_hidden() { }`
- `public bool get_is_death() { }`
- `public string get_yes_text() { }`
- `public string get_no_text() { }`
- `public int get_yes_id() { }`
- `public int get_no_id() { }`
- `public int delta_for(int index) { }`
- `public int is_for(int index) { }`
- `public int less_for(int index) { }`
- `public static int parse_int(string raw) { }`
- `public static string option_text(string raw) { }`
- `public static int option_id(string raw) { }`

## `event_table` (TypeDefIndex 3697)

**字段**

- `public event_record[] data; // 0x10`

## `friendship_role` (TypeDefIndex 3698)

**字段**

- `public int id; // 0x10`
- `public int level; // 0x14`
- `public int exp; // 0x18`
- `public int gift_number; // 0x1C`
- `public int gift_number_max; // 0x20`

## `friendship_save` (TypeDefIndex 3699)

**字段**

- `public int version; // 0x10`
- `public List<friendship_role> roles; // 0x18`

## `friendship_gift` (TypeDefIndex 3700)

**字段**

- `public int id; // 0x10`
- `public string name; // 0x18`
- `public int price; // 0x20`
- `public int[] exp; // 0x28`
- `private static friendship_save cache; // 0x0`
- `private static List<friendship_gift> gifts; // 0x8`
- `private static Dictionary<int, string[]> talks; // 0x10`

**方法**

- `public int exp_today(DateTime now) { }`
- `public bool bonus_today(DateTime now) { }`
- `public static string get_save_path() { }`
- `public static friendship_save load(bool reload = False) { }`
- `public static void save(friendship_save data) { }`
- `private static void ensure_role(friendship_save data, int id) { }`
- `public static friendship_role role(int id, friendship_save data) { }`
- `private static friendship_role find_role(friendship_save data, int id) { }`
- `public static int level_cost(int level, int role_id) { }`
- `public static int need_next(friendship_role item) { }`
- `public static int total_exp(friendship_role item) { }`
- `public static int add_exp(friendship_role item, int amount) { }`
- `public static int bond_tier(friendship_role item) { }`
- `public static bool ssr_unlocked(friendship_save data) { }`
- `public static void apply_talents(List<int> talents, friendship_save data) { }`
- `private static void add_talent(List<int> talents, int id) { }`
- `public static int weekday_index(DateTime now) { }`
- `public static List<friendship_gift> load_gifts() { }`
- `public static friendship_gift gift(int id) { }`
- `public static string talk_for(int role_id, int level, DateTime now, int day_offset = 0) { }`
- `public static int talk_stage(int level) { }`
- `private static void load_talks() { }`
- `private static int parseInt(string raw) { }`

## `game_session` (TypeDefIndex 3702)

**字段**

- `public game_state state; // 0x10`
- `public event_record current; // 0x18`
- `public bool finished; // 0x20`
- `public string finish_reason; // 0x28`
- `public string last_delta_text; // 0x30`
- `private event_database db; // 0x40`
- `private Random rng; // 0x48`

**方法**

- `public int get_life_year() { }`
- `private void set_life_year(int value) { }`
- `public bool get_has_choice() { }`
- `public bool get_has_jump() { }`
- `public bool get_show_continue() { }`
- `public string get_yes_text() { }`
- `public string get_no_text() { }`
- `public string get_continue_text() { }`
- `public bool start(event_database database, int seed = 0) { }`
- `public bool restore(event_database database, save_data save) { }`
- `public bool choose(bool yes) { }`
- `public bool proceed() { }`
- `private bool enter(event_record next, int last_year) { }`
- `private void apply_event(event_record next, int last_year) { }`
- `private void year_change(event_record record, int last_year) { }`
- `private void apply_effects(event_record next) { }`
- `private event_record make_error_event(event_record source, int target) { }`
- `private int[] snapshot_attrs() { }`
- `private string describe_delta(event_record source, int[] before) { }`
- `public string attr_summary() { }`
- `public string stat_summary() { }`

## `game_state` (TypeDefIndex 3703)

**字段**

- `public int year; // 0x10`
- `public int str; // 0x14`
- `public int wit; // 0x18`
- `public int physique; // 0x1C`
- `public int fam; // 0x20`
- `public int phy; // 0x24`
- `public int lick; // 0x28`
- `public int agi; // 0x2C`
- `public int charm; // 0x30`
- `public int site; // 0x34`
- `public int profession; // 0x38`
- `public int event_id; // 0x3C`
- `public bool ended; // 0x40`
- `public static readonly string[] ATTR_NAMES; // 0x0`

**方法**

- `public int get_attr(int index) { }`
- `public void add_attr(int index, int delta) { }`
- `public void apply(event_record source) { }`
- `public bool can_use(event_record source) { }`
- `public void copy_from(save_data save) { }`

## `PlayerSaveData` (TypeDefIndex 3704)

**字段**

- `public int powerAtt; // 0x10`
- `public int wisdomAtt; // 0x14`
- `public int physiqueAtt; // 0x18`
- `public int familyAtt; // 0x1C`
- `public int level; // 0x20`
- `public int unExperience; // 0x24`
- `public int useProgressExp; // 0x28`
- `public int attribute; // 0x2C`
- `public int resetUnmber; // 0x30`
- `public string unUsedTime; // 0x38`
- `public string upDateTime; // 0x40`
- `public int getTalentsCount; // 0x48`
- `public int upDateTalentsCount; // 0x4C`
- `public int playEventNumber; // 0x50`
- `public int localAwardNumber; // 0x54`
- `public int awardFrequency; // 0x58`
- `public string resetDate; // 0x60`
- `private static PlayerSaveData cache; // 0x0`
- `public static int world; // 0x0`
- `public static int isProfession; // 0x4`
- `public static int site; // 0x8`
- `public static int atYear; // 0xC`
- `public static int str; // 0x10`
- `public static int wit; // 0x14`
- `public static int physique; // 0x18`
- `public static int fam; // 0x1C`
- `public static int phy; // 0x20`
- `public static int lick; // 0x24`
- `public static int agi; // 0x28`
- `public static int charm; // 0x2C`
- `public static readonly List<int> talentId; // 0x30`

**方法**

- `public static string get_save_path() { }`
- `public static PlayerSaveData load(bool reload = False) { }`
- `public static void save(PlayerSaveData data) { }`
- `public static void refresh_daily_reset(PlayerSaveData data) { }`
- `public static void delete() { }`
- `private static void migrate_legacy_rewards(PlayerSaveData data) { }`
- `private static string today() { }`
- `public static void clear() { }`

## `save_data` (TypeDefIndex 3707)

**字段**

- `public int version; // 0x10`
- `public int event_id; // 0x14`
- `public int year; // 0x18`
- `public bool ended; // 0x1C`
- `public int str; // 0x20`
- `public int wit; // 0x24`
- `public int physique; // 0x28`
- `public int fam; // 0x2C`
- `public int phy; // 0x30`
- `public int lick; // 0x34`
- `public int agi; // 0x38`
- `public int charm; // 0x3C`
- `public int site; // 0x40`
- `public int profession; // 0x44`

**方法**

- `public static string get_save_path() { }`
- `public static bool exists() { }`
- `public static void save(game_session session) { }`
- `public static save_data load() { }`
- `public static void delete() { }`

## `TalentData` (TypeDefIndex 3709)

**字段**

- `public int id; // 0x10`
- `public string name; // 0x18`
- `public string content; // 0x20`
- `public int weight; // 0x28`
- `public int hiddent; // 0x2C`
- `public int str; // 0x30`
- `public int wit; // 0x34`
- `public int mag; // 0x38`
- `public int fam; // 0x3C`
- `public int phy; // 0x40`
- `public int lick; // 0x44`
- `public int agi; // 0x48`
- `public int charm; // 0x4C`

**方法**

- `public string get_display_name() { }`
- `public int get_rarity() { }`

## `TalentArray` (TypeDefIndex 3710)

**字段**

- `public TalentData[] items; // 0x10`
- `private static readonly string[] TALENT_PATHS; // 0x0`
- `private static readonly Dictionary<int, List<TalentData>> cache; // 0x8`
- `public static readonly List<TalentData> shown; // 0x0`
- `public static readonly List<TalentData> chosen; // 0x8`
- `public static bool needs_roll; // 0x10`
- `public static bool all_mode; // 0x11`
- `public static int current_world; // 0x0`

**方法**

- `public static List<TalentData> roll(int count) { }`
- `private static List<TalentData> get_pool(int world) { }`
- `public static void begin() { }`
- `public static void clear_choice() { }`
- `public static string get_current_name() { }`
- `public static void reset() { }`
- `private static void apply() { }`

## `AdvicePage.` (TypeDefIndex 3715)

**方法**

- `private bool MoveNext() { }`

## `AdvicePage` (TypeDefIndex 3716)

**字段**

- `public float Duration; // 0x20`

**方法**

- `private IEnumerator Start() { }`

## `AwardExpBezierObj` (TypeDefIndex 3717)

**字段**

- `public Vector3 starPos; // 0x20`
- `public Vector3 curvPos; // 0x2C`
- `public Vector3 enPos; // 0x38`
- `public float time; // 0x44`
- `private Vector3 curvePos; // 0x48`
- `private float startTime; // 0x54`

**方法**

- `private void Start() { }`
- `private void Update() { }`
- `private static Vector3 bezier(Vector3 a, Vector3 b, Vector3 c, float t) { }`
- `private static Vector3 random_curve(Vector3 center) { }`

## `AwardPulse` (TypeDefIndex 3718)

**字段**

- `public float scale_amount; // 0x20`
- `public float duration; // 0x24`
- `private Vector3 base_scale; // 0x28`
- `private float time; // 0x34`

**方法**

- `private void Awake() { }`
- `private void Update() { }`

## `ButtonLongPress` (TypeDefIndex 3719)

**字段**

- `private float holdTime; // 0x20`
- `public bool onPress; // 0x24`
- `public bool onUp; // 0x25`
- `public UnityEvent onClick; // 0x28`
- `public UnityEvent onLongPress; // 0x30`
- `private bool held; // 0x38`

**方法**

- `public void OnPointerDown(PointerEventData eventData) { }`
- `public void OnPointerUp(PointerEventData eventData) { }`
- `public void OnPointerExit(PointerEventData eventData) { }`
- `private void press() { }`

## `ClosePanelButton` (TypeDefIndex 3720)

**字段**

- `private Button button; // 0x20`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `private void on_click() { }`

## `DeathAnimator.` (TypeDefIndex 3721)

**方法**

- `private bool MoveNext() { }`

## `DeathAnimator` (TypeDefIndex 3722)

**字段**

- `private static readonly Dictionary<string, Sprite> sprite_cache; // 0x0`
- `private Image dim; // 0x20`
- `private CanvasGroup human_group; // 0x28`
- `private RectTransform human_root; // 0x30`
- `private Image aura; // 0x38`
- `private CanvasGroup stele_group; // 0x40`
- `private RectTransform stele_rect; // 0x48`
- `private CanvasGroup lose_group; // 0x50`
- `private RectTransform lose_rect; // 0x58`
- `private Image lose_img; // 0x60`
- `private CanvasGroup lose_text_group; // 0x68`
- `private Text age_text; // 0x70`
- `private bool victory; // 0x78`
- `private Text hint_text; // 0x80`
- `private Button skip_button; // 0x88`
- `private bool playing; // 0x90`
- `private bool skipped; // 0x91`
- `private Action finished; // 0x98`
- `private Font font; // 0xA0`

**方法**

- `public static DeathAnimator create(Transform parent) { }`
- `public void reset() { }`
- `public void play(int age, bool win, Action callback) { }`
- `private void reset_visuals() { }`
- `private void build() { }`
- `private Image add_part(string name, string sprite_name, Vector2 pos, Vector2 size, Color color, float rotation) { }`
- `private void skip_click() { }`
- `private IEnumerator play_flow() { }`
- `private void update_visual(float time) { }`
- `private static Sprite sprite(string name) { }`
- `private Image add_image(Transform parent, string name, Sprite image, Vector2 pos, Vector2 size, Color color) { }`
- `private Text add_text(Transform parent, string name, string value, int size, Vector2 pos, Vector2 rect_size, Color color, TextAnchor anchor) { }`

## `ExpBallTrail` (TypeDefIndex 3723)

**字段**

- `public Sprite sprite; // 0x20`
- `public Vector2 size; // 0x28`
- `private readonly List<Vector3> history; // 0x30`
- `private Image[] trails; // 0x38`
- `private static readonly Color start_color; // 0x0`
- `private static readonly Color end_color; // 0x10`

**方法**

- `private void Start() { }`
- `private void LateUpdate() { }`
- `private void OnDestroy() { }`

## `ExperienceBezierObj` (TypeDefIndex 3724)

**字段**

- `public Vector3 starPos; // 0x20`
- `public Vector3 curvPos; // 0x2C`
- `public Vector3 enPos; // 0x38`
- `public float time; // 0x44`
- `private Vector3 curvePos; // 0x48`
- `private float startTime; // 0x54`

**方法**

- `private void Start() { }`
- `private void Update() { }`
- `private static Vector3 bezier(Vector3 a, Vector3 b, Vector3 c, float t) { }`
- `private static Vector3 random_curve(Vector3 center) { }`

## `GameStates` (TypeDefIndex 3725)

**字段**

- `public int value__; // 0x0`

## `GameFlow.` (TypeDefIndex 3726)

**字段**

- `public GameStates next; // 0x28`

**方法**

- `private bool MoveNext() { }`

## `GameFlow` (TypeDefIndex 3727)

**字段**

- `public static GameFlow Instance; // 0x0`
- `public GameObject[] Pages; // 0x20`
- `public GameStates State; // 0x28`
- `public float TransitionDuration; // 0x2C`
- `private bool switching; // 0x30`

**方法**

- `private void Awake() { }`
- `private void Start() { }`
- `public void SetState(GameStates next) { }`
- `public void debug_talent() { }`
- `public void debug_property() { }`
- `private void debug_jump(GameStates next) { }`
- `private IEnumerator crossfade(GameStates next) { }`
- `private CanvasGroup get_group(GameObject page) { }`
- `private void apply_state(GameStates next) { }`
- `private void set_group_alpha(GameStates state, float alpha) { }`

## `GiftCodeController.GiftCodeEntry` (TypeDefIndex 3728)

**字段**

- `public string code; // 0x10`
- `public int experience; // 0x18`
- `public int talents; // 0x1C`

## `GiftCodeController.GiftCodeTable` (TypeDefIndex 3729)

**字段**

- `public GiftCodeController.GiftCodeEntry[] codes; // 0x10`

## `GiftCodeController.` (TypeDefIndex 3730)

**方法**

- `private bool MoveNext() { }`

## `GiftCodeController` (TypeDefIndex 3731)

**字段**

- `public InputField CodeInput; // 0x20`
- `public Text TipText; // 0x28`
- `public Text ResultText; // 0x30`
- `public Button SendButton; // 0x38`
- `private string input_act; // 0x40`
- `private GiftCodeController.GiftCodeTable table; // 0x48`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `private void OnEnable() { }`
- `private void load_codes() { }`
- `private void on_end_edit(string value) { }`
- `private void send() { }`
- `private GiftCodeController.GiftCodeEntry find_code(string code) { }`
- `private static bool is_used(string used, string code) { }`
- `private void fail(string message) { }`
- `private void show_tip(string message) { }`
- `private IEnumerator close_after_delay() { }`

## `GiftDragItem` (TypeDefIndex 3732)

**字段**

- `public Action on_drop; // 0x20`
- `public Sprite icon; // 0x28`
- `private GameObject ghost; // 0x30`
- `private RectTransform ghost_rect; // 0x38`
- `private Canvas canvas; // 0x40`

**方法**

- `public void OnBeginDrag(PointerEventData eventData) { }`
- `public void OnDrag(PointerEventData eventData) { }`
- `public void OnEndDrag(PointerEventData eventData) { }`
- `private void move(PointerEventData eventData) { }`

## `LoadingPage.` (TypeDefIndex 3733)

**方法**

- `private bool MoveNext() { }`

## `LoadingPage` (TypeDefIndex 3734)

**字段**

- `public Slider Progress; // 0x20`
- `public Text StatusText; // 0x28`
- `public Text PercentText; // 0x30`
- `public float Duration; // 0x38`

**方法**

- `private IEnumerator Start() { }`

## `MenuAction` (TypeDefIndex 3735)

**字段**

- `public int value__; // 0x0`

## `MenuActionButton` (TypeDefIndex 3736)

**字段**

- `public MenuAction Action; // 0x20`
- `private Button button; // 0x28`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `private void on_click() { }`

## `MenuController` (TypeDefIndex 3737)

**字段**

- `public static MenuController Instance; // 0x0`
- `private const bool friendship_locked = True`
- `public GameObject StrengthenPanel; // 0x20`
- `public GameObject FriendshipPanel; // 0x28`
- `public GameObject GiftPanel; // 0x30`
- `public GameObject AgeTipsPanel; // 0x38`
- `public GameObject WorldSelectPanel; // 0x40`
- `public Image SoundIcon; // 0x48`
- `public Sprite SoundOn; // 0x50`
- `public Sprite SoundOff; // 0x58`
- `private bool muted; // 0x60`

**方法**

- `private void Awake() { }`
- `private void ensure_friendship_controller() { }`
- `private void apply_friendship_lock() { }`
- `private void bring_panels_front() { }`
- `private static void set_front(GameObject panel) { }`
- `public void Run(MenuAction action) { }`
- `public void CloseAll() { }`
- `private void toggle_panel(GameObject panel) { }`
- `private void toggle_sound() { }`
- `private static void set_active(GameObject target, bool active) { }`
- `private static void apply() { }`

## `PlayingController.` (TypeDefIndex 3739)

**字段**

- `public GameObject author_obj; // 0x10`
- `public GameObject row; // 0x20`
- `public event_record record; // 0x28`
- `public Text content; // 0x30`
- `public bool open; // 0x38`
- `public RectTransform triangle_rect; // 0x40`

## `PlayingController.` (TypeDefIndex 3740)

**字段**

- `public GameObject row; // 0x18`

## `PlayingController.` (TypeDefIndex 3741)

**字段**

- `public RectTransform triangle; // 0x20`
- `public RectTransform container; // 0x28`

**方法**

- `private bool MoveNext() { }`

## `PlayingController.` (TypeDefIndex 3742)

**字段**

- `public GameObject row; // 0x20`

**方法**

- `private bool MoveNext() { }`

## `PlayingController.` (TypeDefIndex 3743)

**方法**

- `private bool MoveNext() { }`

## `PlayingController.` (TypeDefIndex 3744)

**字段**

- `public GameObject row; // 0x20`

**方法**

- `private bool MoveNext() { }`

## `PlayingController` (TypeDefIndex 3745)

**字段**

- `public GameObject[] WorldRoots; // 0x20`
- `private game_session session; // 0x28`
- `private event_database database; // 0x30`
- `private GameObject active_root; // 0x38`
- `private readonly Text[] stats; // 0x40`
- `private ScrollRect log_scroll; // 0x48`
- `private RectTransform log_content; // 0x50`
- `private GameObject row_template; // 0x58`
- `private GameObject choice_template; // 0x60`
- `private Button click_button; // 0x68`
- `private GameObject end_view; // 0x70`
- `private Button share_button; // 0x78`
- `private Button rebirth_button; // 0x80`
- `private DeathAnimator death_animator; // 0x88`
- `private bool bound; // 0x90`
- `private bool finishing; // 0x91`
- `private int last_shown_id; // 0x94`
- `private float next_advance_time; // 0x98`
- `private Coroutine scroll_routine; // 0xA0`
- `private bool trimming_rows; // 0xA8`
- `private static Sprite triangle_sprite; // 0x0`

**方法**

- `private void OnEnable() { }`
- `private void OnDisable() { }`
- `private void bind() { }`
- `private void begin_life() { }`
- `private void advance() { }`
- `private void choose_in_row(GameObject row, bool yes) { }`
- `private void append_if_new() { }`
- `private void append_current() { }`
- `private IEnumerator pop_choice(GameObject row) { }`
- `private void add_author_toggle(GameObject row, event_record record) { }`
- `private IEnumerator center_triangle_x(RectTransform triangle, RectTransform container) { }`
- `private GameObject create_author_panel(GameObject row, event_record record, Font font) { }`
- `private void append_system_row(string text) { }`
- `private void scroll_to_bottom_soon() { }`
- `private IEnumerator settle_row(GameObject row) { }`
- `private void trim_rows_soon() { }`
- `private int active_row_count() { }`
- `private IEnumerator scroll_to_bottom() { }`
- `private void bind_choice(GameObject row, event_record record) { }`
- `private void finish_life() { }`
- `private void show_end() { }`
- `private void clear_log() { }`
- `private void refresh_status() { }`
- `private void rebirth() { }`
- `private static Text find_text(Transform root, string path) { }`
- `private static GameObject find_obj(Transform root, string path) { }`
- `private static RectTransform find_rect(Transform root, string path) { }`

## `PlayingPlaceholder` (TypeDefIndex 3746)

**字段**

- `public Text SummaryText; // 0x20`
- `public Button ReturnButton; // 0x28`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `private void OnEnable() { }`
- `private string talent_names() { }`
- `private void back_to_start() { }`

## `PropertyController.` (TypeDefIndex 3747)

## `PropertyController` (TypeDefIndex 3748)

**字段**

- `public Button ReturnButton; // 0x20`
- `public Button RandomButton; // 0x28`
- `public Button EnterButton; // 0x30`
- `public ButtonLongPress PowerAdd; // 0x38`
- `public ButtonLongPress PowerMin; // 0x40`
- `public ButtonLongPress WisdomAdd; // 0x48`
- `public ButtonLongPress WisdomMin; // 0x50`
- `public ButtonLongPress PhysiqueAdd; // 0x58`
- `public ButtonLongPress PhysiqueMin; // 0x60`
- `public ButtonLongPress FamilyAdd; // 0x68`
- `public ButtonLongPress FamilyMin; // 0x70`
- `public Text AvailableText; // 0x78`
- `public Text PowerText; // 0x80`
- `public Text WisdomText; // 0x88`
- `public Text PhysiqueText; // 0x90`
- `public Text FamilyText; // 0x98`
- `public Text TalentText; // 0xA0`
- `public RectTransform TalentContent; // 0xA8`
- `public GameObject TalentItemTemplate; // 0xB0`
- `public Sprite[] TalentBorders; // 0xB8`
- `private int base_power; // 0xC0`
- `private int base_wisdom; // 0xC4`
- `private int base_physique; // 0xC8`
- `private int base_family; // 0xCC`
- `private int add_power; // 0xD0`
- `private int add_wisdom; // 0xD4`
- `private int add_physique; // 0xD8`
- `private int add_family; // 0xDC`
- `private int available; // 0xE0`
- `private float repeat_timer; // 0xE4`

**方法**

- `private void Awake() { }`
- `private void bind_missing() { }`
- `private void bind_stat(ref Text value, ref ButtonLongPress min, ref ButtonLongPress add, string new_value, string new_min, string new_add, string old_value, string old_min, string old_add) { }`
- `private Text find_text(string path) { }`
- `private Button find_button(string path) { }`
- `private ButtonLongPress find_press(string path) { }`
- `private void OnDestroy() { }`
- `private static void hook(ButtonLongPress button, UnityAction action) { }`
- `private void OnEnable() { }`
- `private void Update() { }`
- `private int held_action() { }`
- `private void run_action(int action) { }`
- `private void change_power(int delta) { }`
- `private void change_wisdom(int delta) { }`
- `private void change_physique(int delta) { }`
- `private void change_family(int delta) { }`
- `private void random_points() { }`
- `private void enter_life() { }`
- `private void back_to_talent() { }`
- `private void render() { }`
- `private void render_talents() { }`

## `SafeArea` (TypeDefIndex 3749)

**字段**

- `private Rect LastSafeArea; // 0x20`

**方法**

- `private void Update() { }`

## `SoulBondController.` (TypeDefIndex 3750)

**字段**

- `public friendship_gift item; // 0x18`

## `SoulBondController.` (TypeDefIndex 3751)

**字段**

- `public int index; // 0x18`

## `SoulBondController.` (TypeDefIndex 3752)

**字段**

- `public float seconds; // 0x20`

**方法**

- `private bool MoveNext() { }`

## `SoulBondController` (TypeDefIndex 3753)

**字段**

- `private static readonly Dictionary<string, Sprite> sprite_cache; // 0x0`
- `private friendship_save data; // 0x20`
- `private int current_role; // 0x28`
- `private bool built; // 0x2C`
- `private RectTransform content; // 0x30`
- `private RectTransform page_root; // 0x38`
- `private GameObject overlay_root; // 0x40`
- `private Image portrait; // 0x48`
- `private Image rank_badge; // 0x50`
- `private Image progress_fill; // 0x58`
- `private RectTransform progress_handle; // 0x60`
- `private Text currency_text; // 0x68`
- `private Text name_text; // 0x70`
- `private Text level_text; // 0x78`
- `private Text progress_text; // 0x80`
- `private Text talk_text; // 0x88`
- `private Text footer_text; // 0x90`
- `private Text status_text; // 0x98`
- `private Text lock_text; // 0xA0`
- `private GameObject talk_root; // 0xA8`
- `private Coroutine talk_hide; // 0xB0`
- `private Button sr_tab; // 0xB8`
- `private Button ssr_tab; // 0xC0`
- `private Image sr_tab_image; // 0xC8`
- `private Image ssr_tab_image; // 0xD0`
- `private readonly Image[] milestone_hearts; // 0xD8`
- `private readonly Text[] milestone_labels; // 0xE0`
- `private readonly Image[] heart_fills; // 0xE8`
- `private int heart_tip; // 0xF0`
- `private int talk_cycle; // 0xF4`
- `private GameObject gift_panel; // 0xF8`
- `private RectTransform gift_grid; // 0x100`
- `private Text gift_count_text; // 0x108`
- `private Text gift_stock_text; // 0x110`
- `private SoulBondSpine spine; // 0x118`
- `private Font font; // 0x120`
- `private DateTime now; // 0x128`
- `private readonly List<GameObject> hidden_chrome; // 0x130`

**方法**

- `private void OnEnable() { }`
- `private void OnDisable() { }`
- `private void hide_menu_chrome() { }`
- `private void restore_menu_chrome() { }`
- `public void debug_add_currency() { }`
- `public void debug_add_gift() { }`
- `public void debug_reset_bond() { }`
- `private void build() { }`
- `private void close_page() { }`
- `private void build_gift_panel() { }`
- `private void rebuild_gift_grid() { }`
- `private void add_gift_cell(friendship_gift item, Vector2 pos) { }`
- `private void refresh() { }`
- `private void update_tabs(friendship_role sr, friendship_role ssr) { }`
- `private void update_heart_bar(friendship_role role) { }`
- `private static int exp_to_level(int role_id, int level) { }`
- `private void update_milestones(friendship_role role) { }`
- `private string bonus_text() { }`
- `private void switch_role(int role) { }`
- `private void refresh_talk() { }`
- `private IEnumerator hide_talk(float seconds) { }`
- `private void open_gift_panel() { }`
- `private void close_gift_panel() { }`
- `private void send_gift(friendship_gift item) { }`
- `private void add_heart_button(Image heart, int index) { }`
- `private void toggle_heart_tip(int index) { }`
- `private void set_status(string text) { }`
- `private Sprite gift_sprite(int id) { }`
- `private static Sprite sprite(string name) { }`
- `private RectTransform add_rect(Transform parent, string name, Vector2 pos, Vector2 size) { }`
- `private Image add_image(Transform parent, string name, Sprite image, Vector2 pos, Vector2 size, Color color) { }`
- `private static Image add_stretch_image(Transform parent, string name, Sprite image, Color color) { }`
- `private Text add_text(Transform parent, string name, string value, int size, Vector2 pos, Vector2 rect_size, Color color, TextAnchor anchor) { }`
- `private Button add_button(Transform parent, string name, string label, int size, Vector2 pos, Vector2 rect_size, Color background, UnityAction action) { }`
- `private Button add_icon_button(Transform parent, string name, string sprite_name, Vector2 pos, Vector2 size, UnityAction action) { }`
- `private static void stretch(RectTransform rect) { }`

## `SoulBondSpine` (TypeDefIndex 3754)

**字段**

- `private SkeletonGraphic sr_model; // 0x20`
- `private SkeletonGraphic ssr_model; // 0x28`
- `private int current_role; // 0x30`
- `private Material source_material; // 0x38`

**方法**

- `public bool get_ready() { }`
- `public bool has_role(int role) { }`
- `public static SoulBondSpine create(Transform parent, Material material) { }`
- `public void retry() { }`
- `private void build(Material material) { }`
- `private SkeletonGraphic create_model(string json_path, string atlas_path, string texture_path, Vector2 position, string idle_animation, Material material) { }`
- `public void show_role(int role) { }`
- `public void play_talk() { }`
- `public void play_gift() { }`
- `public void play_idle() { }`
- `private void play_anim(string name) { }`

## `SoulStrengthenController.` (TypeDefIndex 3755)

**字段**

- `public GameObject clone; // 0x18`
- `public int exp; // 0x20`

## `SoulStrengthenController.` (TypeDefIndex 3756)

**字段**

- `public GameObject fx; // 0x20`

**方法**

- `private bool MoveNext() { }`

## `SoulStrengthenController.` (TypeDefIndex 3757)

**方法**

- `private bool MoveNext() { }`

## `SoulStrengthenController.` (TypeDefIndex 3758)

**字段**

- `public Transform target; // 0x20`
- `public Vector3 end; // 0x30`
- `public float duration; // 0x3C`

**方法**

- `private bool MoveNext() { }`

## `SoulStrengthenController.` (TypeDefIndex 3759)

**字段**

- `public Transform target; // 0x20`
- `public Vector3 from; // 0x28`
- `public Vector3 to; // 0x34`
- `public float duration; // 0x40`

**方法**

- `private bool MoveNext() { }`

## `SoulStrengthenController.` (TypeDefIndex 3760)

**方法**

- `private bool MoveNext() { }`

## `SoulStrengthenController` (TypeDefIndex 3761)

**字段**

- `public Button ReturnButton; // 0x20`
- `public Text UnusedExperienceText; // 0x28`
- `public Text UsedAttributeText; // 0x30`
- `public Text LevelText; // 0x38`
- `public Text ResetLabelText; // 0x40`
- `public Text ResetCountText; // 0x48`
- `public Slider ProgressBar; // 0x50`
- `public Text ProgressText; // 0x58`
- `public Button ResetButton; // 0x60`
- `public ButtonLongPress UpgradeButton; // 0x68`
- `public Button PowerButton; // 0x70`
- `public Button WisdomButton; // 0x78`
- `public Button PhysiqueButton; // 0x80`
- `public Button FamilyButton; // 0x88`
- `public Text PowerText; // 0x90`
- `public Text WisdomText; // 0x98`
- `public Text PhysiqueText; // 0xA0`
- `public Text FamilyText; // 0xA8`
- `public GameObject AwardRoot; // 0xB0`
- `public GameObject AwardWhite; // 0xB8`
- `public GameObject AwardGold; // 0xC0`
- `public RectTransform AwardStartLeft; // 0xC8`
- `public RectTransform AwardStartRight; // 0xD0`
- `public RectTransform AwardEndLeft; // 0xD8`
- `public RectTransform AwardEndRight; // 0xE0`
- `public RectTransform AwardCurve; // 0xE8`
- `public RectTransform AbsorbPoint; // 0xF0`
- `public GameObject AbsorbTemplate; // 0xF8`
- `public GameObject FlyTemplate; // 0x100`
- `public RectTransform FlyStart; // 0x108`
- `public RectTransform FlyEnd; // 0x110`
- `public RectTransform FlyCurve; // 0x118`
- `public bool EnableAwardRain; // 0x120`
- `private PlayerSaveData data; // 0x128`
- `private int level_exp; // 0x130`
- `private float hold_timer; // 0x134`
- `private Coroutine reset_tip; // 0x138`
- `private float award_timer; // 0x140`
- `private int which_award_number; // 0x144`
- `private GameObject absorb_fx; // 0x148`
- `private readonly Queue<int> award_exp_queue; // 0x150`
- `private bool award_exp_flowing; // 0x158`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `private void OnEnable() { }`
- `private void OnDisable() { }`
- `private void fix_award_visuals() { }`
- `private static void fix_award_label(GameObject template) { }`
- `private void start_float() { }`
- `private IEnumerator float_loop(Transform target, Vector3 end, float duration) { }`
- `private IEnumerator float_step(Transform target, Vector3 from, Vector3 to, float duration) { }`
- `private void play_absorb() { }`
- `private IEnumerator absorb_anim(GameObject fx) { }`
- `private static float piecewise(float t, float a, float b, float c) { }`
- `private void play_fly() { }`
- `private void Update() { }`
- `private void refresh_award() { }`
- `private void spawn_award() { }`
- `private void collect_award(GameObject clone, int exp) { }`
- `private IEnumerator award_exp_flow() { }`
- `public void debug_trigger_rain() { }`
- `private void upgrade_once() { }`
- `private void add_power() { }`
- `private void add_wisdom() { }`
- `private void add_physique() { }`
- `private void add_family() { }`
- `private void reset_points() { }`
- `private void show_reset_tip() { }`
- `private IEnumerator reset_tip_flow() { }`
- `private void close() { }`
- `private void render() { }`
- `private static int exp_for_level(int level) { }`

## `TalentController.TalentItemView` (TypeDefIndex 3762)

**字段**

- `public TalentData data; // 0x10`
- `public Image border; // 0x18`
- `public Text label; // 0x20`

## `TalentController.` (TypeDefIndex 3763)

**字段**

- `public TalentController.TalentItemView view; // 0x10`

## `TalentController` (TypeDefIndex 3764)

**字段**

- `public Button ReturnButton; // 0x20`
- `public Button RerollButton; // 0x28`
- `public Button SubmitButton; // 0x30`
- `public Button HaveAllTalentButton; // 0x38`
- `public RectTransform ListContent; // 0x40`
- `public GameObject ItemTemplate; // 0x48`
- `public Sprite[] Borders; // 0x50`
- `public Sprite SelectedBorder; // 0x58`
- `public Sprite SubmitDisabledSprite; // 0x60`
- `private readonly List<TalentController.TalentItemView> views; // 0x68`
- `private Sprite submit_normal_sprite; // 0x70`

**方法**

- `private void Awake() { }`
- `private void cache_submit_sprites() { }`
- `private void OnDestroy() { }`
- `private void OnEnable() { }`
- `private void Update() { }`
- `private void bind_all_button() { }`
- `private void select_all() { }`
- `private void roll_talents() { }`
- `private void reroll() { }`
- `private void render_list() { }`
- `private void toggle(TalentController.TalentItemView view) { }`
- `private void refresh_views() { }`
- `private bool can_submit() { }`
- `private void update_status() { }`
- `private void submit() { }`
- `private void back_to_start() { }`

## `TalentShine` (TypeDefIndex 3765)

**字段**

- `public float duration; // 0x20`
- `public float width; // 0x24`
- `public float alpha; // 0x28`
- `private RawImage shine; // 0x30`
- `private RectTransform shine_rect; // 0x38`
- `private float offset; // 0x40`
- `private Texture2D texture; // 0x48`

**方法**

- `private void Start() { }`
- `private void Update() { }`
- `private void OnDestroy() { }`

## `WorldCutTo.` (TypeDefIndex 3766)

**字段**

- `public int world; // 0x28`

**方法**

- `private bool MoveNext() { }`

## `WorldCutTo` (TypeDefIndex 3767)

**字段**

- `private static readonly Dictionary<string, Sprite> cache; // 0x0`
- `private static bool playing; // 0x8`
- `private CanvasGroup group; // 0x20`
- `private RectTransform left; // 0x28`
- `private RectTransform right; // 0x30`
- `private RectTransform disk; // 0x38`
- `private Action done; // 0x40`

**方法**

- `public static void play(int world, Action callback) { }`
- `private void build(int world) { }`
- `private IEnumerator run(int world) { }`
- `private Image add_stretch_image(Transform parent, string name, Color color) { }`
- `private Image add_image(Transform parent, string name, Sprite image, Vector2 pos, Vector2 size, Color color) { }`
- `private static Sprite sprite(string name) { }`

## `WorldSelectController` (TypeDefIndex 3768)

**字段**

- `public static WorldSelectController Instance; // 0x0`
- `public GameObject Panel; // 0x20`
- `public Button MagicButton; // 0x28`
- `public Button XiuxianButton; // 0x30`
- `public Button CityButton; // 0x38`
- `public Button RandomButton; // 0x40`
- `public Button CloseButton; // 0x48`

**方法**

- `private void Awake() { }`
- `private void OnDestroy() { }`
- `public void show() { }`
- `public void hide() { }`
- `private void pick_magic() { }`
- `private void pick_xiuxian() { }`
- `private void pick_city() { }`
- `private void pick_random() { }`
- `private void select(int world) { }`

## `UnitySourceGeneratedAssemblyMonoScriptTypes_v1.MonoScriptData` (TypeDefIndex 3769)

**字段**

- `public byte[] FilePathsData; // 0x0`
- `public byte[] TypesData; // 0x8`
- `public int TotalTypes; // 0x10`
- `public int TotalFiles; // 0x14`
- `public bool IsEditorOnly; // 0x18`

## `UnitySourceGeneratedAssemblyMonoScriptTypes_v1` (TypeDefIndex 3770)

**方法**

- `private static UnitySourceGeneratedAssemblyMonoScriptTypes_v1.MonoScriptData Get() { }`

## `Event` (TypeDefIndex 3776)

**字段**

- `internal IntPtr m_Ptr; // 0x10`
- `private static Event s_Current; // 0x0`
- `private static Event s_MasterEvent; // 0x8`

**方法**

- `public EventType get_rawType() { }`
- `public Vector2 get_mousePosition() { }`
- `public void set_mousePosition(Vector2 value) { }`
- `public Vector2 get_delta() { }`
- `public void set_delta(Vector2 value) { }`
- `public PointerType get_pointerType() { }`
- `public int get_button() { }`
- `public EventModifiers get_modifiers() { }`
- `public void set_modifiers(EventModifiers value) { }`
- `public float get_pressure() { }`
- `public float get_twist() { }`
- `public Vector2 get_tilt() { }`
- `public PenStatus get_penStatus() { }`
- `public int get_clickCount() { }`
- `public char get_character() { }`
- `public void set_character(char value) { }`
- `public KeyCode get_keyCode() { }`
- `public void set_keyCode(KeyCode value) { }`
- `public int get_displayIndex() { }`
- `public void set_displayIndex(int value) { }`
- `public EventType get_type() { }`
- `public void set_type(EventType value) { }`
- `public string get_commandName() { }`
- `public void set_commandName(string value) { }`
- `private void Internal_Use() { }`
- `private static IntPtr Internal_Create(int displayIndex) { }`
- `private static void Internal_Destroy(IntPtr ptr) { }`
- `internal void CopyFromPtr(IntPtr ptr) { }`
- `public static bool PopEvent(Event outEvent) { }`
- `private static void Internal_SetNativeEvent(IntPtr ptr) { }`
- `internal static void Internal_MakeMasterEventCurrent(int displayIndex) { }`
- `internal static int GetDoubleClickTime() { }`
- `protected override void Finalize() { }`
- `internal void CopyFrom(Event e) { }`
- `public bool get_shift() { }`
- `public static Event get_current() { }`
- `public static void set_current(Event value) { }`
- `public bool get_isKey() { }`
- `public bool get_isMouse() { }`
- `internal bool get_isDirectManipulationDevice() { }`
- `public static Event KeyboardEvent(string key) { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public override string ToString() { }`
- `public void Use() { }`
- `private void get_mousePosition_Injected(out Vector2 ret) { }`
- `private void set_mousePosition_Injected(ref Vector2 value) { }`
- `private void get_delta_Injected(out Vector2 ret) { }`
- `private void set_delta_Injected(ref Vector2 value) { }`
- `private void get_tilt_Injected(out Vector2 ret) { }`

## `EventType` (TypeDefIndex 3777)

**字段**

- `public int value__; // 0x0`

## `EventModifiers` (TypeDefIndex 3778)

**字段**

- `public int value__; // 0x0`

## `PointerType` (TypeDefIndex 3779)

**字段**

- `public int value__; // 0x0`

## `EventInterests` (TypeDefIndex 3780)

**方法**

- `public bool get_wantsMouseMove() { }`
- `public void set_wantsMouseMove(bool value) { }`
- `public bool get_wantsMouseEnterLeaveWindow() { }`
- `public void set_wantsMouseEnterLeaveWindow(bool value) { }`
- `public bool get_wantsLessLayoutEvents() { }`
- `public bool WantsEvent(EventType type) { }`
- `public bool WantsLayoutPass(EventType type) { }`

## `GUI.WindowFunction` (TypeDefIndex 3781)

**方法**

- `public virtual void Invoke(int id) { }`

## `GUI` (TypeDefIndex 3782)

**字段**

- `private static int s_HotTextField; // 0x0`
- `private static readonly int s_BoxHash; // 0x4`
- `private static readonly int s_ButonHash; // 0x8`
- `private static readonly int s_RepeatButtonHash; // 0xC`
- `private static readonly int s_ToggleHash; // 0x10`
- `private static readonly int s_ButtonGridHash; // 0x14`
- `private static readonly int s_SliderHash; // 0x18`
- `private static readonly int s_BeginGroupHash; // 0x1C`
- `private static readonly int s_ScrollviewHash; // 0x20`
- `private static GUISkin s_Skin; // 0x30`
- `internal static Rect s_ToolTipRect; // 0x38`

**方法**

- `public static Color get_color() { }`
- `public static void set_color(Color value) { }`
- `public static Color get_backgroundColor() { }`
- `public static void set_backgroundColor(Color value) { }`
- `public static Color get_contentColor() { }`
- `public static void set_contentColor(Color value) { }`
- `public static bool get_changed() { }`
- `public static void set_changed(bool value) { }`
- `public static bool get_enabled() { }`
- `public static void set_enabled(bool value) { }`
- `internal static void set_nextScrollStepTime(DateTime value) { }`
- `public static void set_skin(GUISkin value) { }`
- `public static GUISkin get_skin() { }`
- `internal static void DoSetSkin(GUISkin newSkin) { }`
- `public static Matrix4x4 get_matrix() { }`
- `public static void set_matrix(Matrix4x4 value) { }`
- `public static void Label(Rect position, string text) { }`
- `public static void Label(Rect position, GUIContent content, GUIStyle style) { }`
- `public static void Box(Rect position, string text) { }`
- `public static void Box(Rect position, GUIContent content, GUIStyle style) { }`
- `private static void DoLabel(Rect position, GUIContent content, GUIStyle style) { }`
- `internal static GenericStack get_scrollViewStates() { }`
- `internal static void CallWindowDelegate(GUI.WindowFunction func, int id, int instanceID, GUISkin _skin, int forceRect, float width, float height, GUIStyle style) { }`
- `private static void get_color_Injected(out Color ret) { }`
- `private static void set_color_Injected(ref Color value) { }`
- `private static void get_backgroundColor_Injected(out Color ret) { }`
- `private static void set_backgroundColor_Injected(ref Color value) { }`
- `private static void get_contentColor_Injected(out Color ret) { }`
- `private static void set_contentColor_Injected(ref Color value) { }`

## `GUIClip.ParentClipScope` (TypeDefIndex 3783)

**字段**

- `private bool m_Disposed; // 0x0`

**方法**

- `public void Dispose() { }`

## `GUIClip` (TypeDefIndex 3784)

**方法**

- `internal static Rect get_visibleRect() { }`
- `internal static void Internal_Pop() { }`
- `internal static int Internal_GetCount() { }`
- `internal static Matrix4x4 GetMatrix() { }`
- `internal static void SetMatrix(Matrix4x4 m) { }`
- `internal static void Internal_PushParentClip(Matrix4x4 objectTransform, Rect clipRect) { }`
- `internal static void Internal_PushParentClip(Matrix4x4 renderTransform, Matrix4x4 inputTransform, Rect clipRect) { }`
- `internal static void Internal_PopParentClip() { }`
- `private static void get_visibleRect_Injected(out Rect ret) { }`
- `private static void GetMatrix_Injected(out Matrix4x4 ret) { }`
- `private static void SetMatrix_Injected(ref Matrix4x4 m) { }`
- `private static void Internal_PushParentClip_Injected(ref Matrix4x4 renderTransform, ref Matrix4x4 inputTransform, ref Rect clipRect) { }`

## `GUIContent` (TypeDefIndex 3785)

**字段**

- `private string m_Text; // 0x10`
- `private Texture m_Image; // 0x18`
- `private string m_Tooltip; // 0x20`
- `private Action OnTextChanged; // 0x28`
- `private static readonly GUIContent s_Text; // 0x0`
- `private static readonly GUIContent s_Image; // 0x8`
- `private static readonly GUIContent s_TextImage; // 0x10`
- `public static GUIContent none; // 0x18`

**方法**

- `public string get_text() { }`
- `public void set_text(string value) { }`
- `public void set_image(Texture value) { }`
- `public string get_tooltip() { }`
- `public void set_tooltip(string value) { }`
- `internal static GUIContent Temp(string t) { }`
- `internal static void ClearStaticCache() { }`
- `public override string ToString() { }`

## `ScaleMode` (TypeDefIndex 3786)

**字段**

- `public int value__; // 0x0`

## `FocusType` (TypeDefIndex 3787)

**字段**

- `public int value__; // 0x0`

## `GUILayout` (TypeDefIndex 3788)

**方法**

- `public static GUILayoutOption Width(float width) { }`
- `public static GUILayoutOption Height(float height) { }`

## `GUILayoutOption.Type` (TypeDefIndex 3789)

**字段**

- `public int value__; // 0x0`

## `GUILayoutOption` (TypeDefIndex 3790)

**字段**

- `internal GUILayoutOption.Type type; // 0x10`
- `internal object value; // 0x18`

## `GUILayoutUtility.LayoutCache` (TypeDefIndex 3791)

**字段**

- `internal GUILayoutGroup topLevel; // 0x18`
- `internal GenericStack layoutGroups; // 0x20`
- `internal GUILayoutGroup windows; // 0x28`

**方法**

- `private void set_id(int value) { }`
- `public void ResetCursor() { }`

## `GUILayoutUtility` (TypeDefIndex 3792)

**字段**

- `private static readonly Dictionary<int, GUILayoutUtility.LayoutCache> s_StoredLayouts; // 0x0`
- `private static readonly Dictionary<int, GUILayoutUtility.LayoutCache> s_StoredWindows; // 0x8`
- `internal static GUILayoutUtility.LayoutCache current; // 0x10`
- `internal static readonly Rect kDummyRect; // 0x18`

**方法**

- `private static Rect Internal_GetWindowRect(int windowID) { }`
- `private static void Internal_MoveWindow(int windowID, Rect r) { }`
- `internal static GUILayoutUtility.LayoutCache GetLayoutCache(int instanceID, bool isWindow) { }`
- `internal static GUILayoutUtility.LayoutCache SelectIDList(int instanceID, bool isWindow) { }`
- `internal static void RemoveSelectedIdList(int instanceID, bool isWindow) { }`
- `internal static void Begin(int instanceID) { }`
- `internal static void BeginContainer(GUILayoutUtility.LayoutCache cache) { }`
- `internal static void BeginWindow(int windowID, GUIStyle style, GUILayoutOption[] options) { }`
- `internal static void Layout() { }`
- `internal static void LayoutFromEditorWindow() { }`
- `internal static void LayoutFromContainer(float w, float h) { }`
- `internal static void LayoutFreeGroup(GUILayoutGroup toplevel) { }`
- `private static void LayoutSingleGroup(GUILayoutGroup i) { }`
- `private static void Internal_GetWindowRect_Injected(int windowID, out Rect ret) { }`
- `private static void Internal_MoveWindow_Injected(int windowID, ref Rect r) { }`

## `GUISettings` (TypeDefIndex 3793)

**字段**

- `private bool m_DoubleClickSelectsWord; // 0x10`
- `private bool m_TripleClickSelectsLine; // 0x11`
- `private Color m_CursorColor; // 0x14`
- `private float m_CursorFlashSpeed; // 0x24`
- `private Color m_SelectionColor; // 0x28`

## `GUISkin.SkinChangedDelegate` (TypeDefIndex 3794)

**方法**

- `public virtual void Invoke() { }`

## `GUISkin` (TypeDefIndex 3795)

**字段**

- `private Font m_Font; // 0x18`
- `private GUIStyle m_box; // 0x20`
- `private GUIStyle m_button; // 0x28`
- `private GUIStyle m_toggle; // 0x30`
- `private GUIStyle m_label; // 0x38`
- `private GUIStyle m_textField; // 0x40`
- `private GUIStyle m_textArea; // 0x48`
- `private GUIStyle m_window; // 0x50`
- `private GUIStyle m_horizontalSlider; // 0x58`
- `private GUIStyle m_horizontalSliderThumb; // 0x60`
- `private GUIStyle m_horizontalSliderThumbExtent; // 0x68`
- `private GUIStyle m_verticalSlider; // 0x70`
- `private GUIStyle m_verticalSliderThumb; // 0x78`
- `private GUIStyle m_verticalSliderThumbExtent; // 0x80`
- `private GUIStyle m_SliderMixed; // 0x88`
- `private GUIStyle m_horizontalScrollbar; // 0x90`
- `private GUIStyle m_horizontalScrollbarThumb; // 0x98`
- `private GUIStyle m_horizontalScrollbarLeftButton; // 0xA0`
- `private GUIStyle m_horizontalScrollbarRightButton; // 0xA8`
- `private GUIStyle m_verticalScrollbar; // 0xB0`
- `private GUIStyle m_verticalScrollbarThumb; // 0xB8`
- `private GUIStyle m_verticalScrollbarUpButton; // 0xC0`
- `private GUIStyle m_verticalScrollbarDownButton; // 0xC8`
- `private GUIStyle m_ScrollView; // 0xD0`
- `internal GUIStyle[] m_CustomStyles; // 0xD8`
- `private GUISettings m_Settings; // 0xE0`
- `internal static GUIStyle ms_Error; // 0x0`
- `private Dictionary<string, GUIStyle> m_Styles; // 0xE8`
- `internal static GUISkin.SkinChangedDelegate m_SkinChanged; // 0x8`
- `internal static GUISkin current; // 0x10`

**方法**

- `internal void OnEnable() { }`
- `internal static void CleanupRoots() { }`
- `public Font get_font() { }`
- `public void set_font(Font value) { }`
- `public GUIStyle get_box() { }`
- `public void set_box(GUIStyle value) { }`
- `public GUIStyle get_label() { }`
- `public void set_label(GUIStyle value) { }`
- `public GUIStyle get_textField() { }`
- `public void set_textField(GUIStyle value) { }`
- `public GUIStyle get_textArea() { }`
- `public void set_textArea(GUIStyle value) { }`
- `public GUIStyle get_button() { }`
- `public void set_button(GUIStyle value) { }`
- `public GUIStyle get_toggle() { }`
- `public void set_toggle(GUIStyle value) { }`
- `public GUIStyle get_window() { }`
- `public void set_window(GUIStyle value) { }`
- `public GUIStyle get_horizontalSlider() { }`
- `public void set_horizontalSlider(GUIStyle value) { }`
- `public GUIStyle get_horizontalSliderThumb() { }`
- `public void set_horizontalSliderThumb(GUIStyle value) { }`
- `internal GUIStyle get_horizontalSliderThumbExtent() { }`
- `internal void set_horizontalSliderThumbExtent(GUIStyle value) { }`
- `internal GUIStyle get_sliderMixed() { }`
- `internal void set_sliderMixed(GUIStyle value) { }`
- `public GUIStyle get_verticalSlider() { }`
- `public void set_verticalSlider(GUIStyle value) { }`
- `public GUIStyle get_verticalSliderThumb() { }`
- `public void set_verticalSliderThumb(GUIStyle value) { }`
- `internal GUIStyle get_verticalSliderThumbExtent() { }`
- `internal void set_verticalSliderThumbExtent(GUIStyle value) { }`
- `public GUIStyle get_horizontalScrollbar() { }`
- `public void set_horizontalScrollbar(GUIStyle value) { }`
- `public GUIStyle get_horizontalScrollbarThumb() { }`
- `public void set_horizontalScrollbarThumb(GUIStyle value) { }`
- `public GUIStyle get_horizontalScrollbarLeftButton() { }`
- `public void set_horizontalScrollbarLeftButton(GUIStyle value) { }`
- `public GUIStyle get_horizontalScrollbarRightButton() { }`
- `public void set_horizontalScrollbarRightButton(GUIStyle value) { }`
- `public GUIStyle get_verticalScrollbar() { }`
- `public void set_verticalScrollbar(GUIStyle value) { }`
- `public GUIStyle get_verticalScrollbarThumb() { }`
- `public void set_verticalScrollbarThumb(GUIStyle value) { }`
- `public GUIStyle get_verticalScrollbarUpButton() { }`
- `public void set_verticalScrollbarUpButton(GUIStyle value) { }`
- `public GUIStyle get_verticalScrollbarDownButton() { }`
- `public void set_verticalScrollbarDownButton(GUIStyle value) { }`
- `public GUIStyle get_scrollView() { }`
- `public void set_scrollView(GUIStyle value) { }`
- `public GUIStyle[] get_customStyles() { }`
- `public void set_customStyles(GUIStyle[] value) { }`
- `public GUISettings get_settings() { }`
- `internal static GUIStyle get_error() { }`
- `internal void Apply() { }`
- `private void BuildStyleCache() { }`
- `public GUIStyle GetStyle(string styleName) { }`
- `public GUIStyle FindStyle(string styleName) { }`
- `internal void MakeCurrent() { }`
- `public IEnumerator GetEnumerator() { }`

## `GUIStyleState` (TypeDefIndex 3796)

**字段**

- `internal IntPtr m_Ptr; // 0x10`
- `private readonly GUIStyle m_SourceStyle; // 0x18`

**方法**

- `public void set_textColor(Color value) { }`
- `private static IntPtr Init() { }`
- `private void Cleanup() { }`
- `internal static GUIStyleState GetGUIStyleState(GUIStyle sourceStyle, IntPtr source) { }`
- `protected override void Finalize() { }`
- `private void set_textColor_Injected(ref Color value) { }`

## `GUIStyle` (TypeDefIndex 3797)

**字段**

- `internal IntPtr m_Ptr; // 0x10`
- `private GUIStyleState m_Normal; // 0x18`
- `private GUIStyleState m_Hover; // 0x20`
- `private GUIStyleState m_Active; // 0x28`
- `private GUIStyleState m_Focused; // 0x30`
- `private GUIStyleState m_OnNormal; // 0x38`
- `private GUIStyleState m_OnHover; // 0x40`
- `private GUIStyleState m_OnActive; // 0x48`
- `private GUIStyleState m_OnFocused; // 0x50`
- `private RectOffset m_Border; // 0x58`
- `private RectOffset m_Padding; // 0x60`
- `private RectOffset m_Margin; // 0x68`
- `private RectOffset m_Overflow; // 0x70`
- `private string m_Name; // 0x78`
- `internal static bool showKeyboardFocus; // 0x0`
- `private static GUIStyle s_None; // 0x8`

**方法**

- `internal string get_rawName() { }`
- `internal void set_rawName(string value) { }`
- `public float get_fixedWidth() { }`
- `public float get_fixedHeight() { }`
- `public bool get_stretchWidth() { }`
- `public bool get_stretchHeight() { }`
- `public void set_stretchHeight(bool value) { }`
- `private static IntPtr Internal_Create(GUIStyle self) { }`
- `private static void Internal_Destroy(IntPtr self) { }`
- `private IntPtr GetStyleStatePtr(int idx) { }`
- `private IntPtr GetRectOffsetPtr(int idx) { }`
- `private void Internal_Draw(Rect screenRect, GUIContent content, bool isHover, bool isActive, bool on, bool hasKeyboardFocus) { }`
- `private void Internal_Draw2(Rect position, GUIContent content, int controlID, bool on) { }`
- `internal static void SetMouseTooltip(string tooltip, Rect screenRect) { }`
- `internal static bool IsTooltipActive(string tooltip) { }`
- `internal static void SetDefaultFont(Font font) { }`
- `protected override void Finalize() { }`
- `public string get_name() { }`
- `public void set_name(string value) { }`
- `public GUIStyleState get_normal() { }`
- `public RectOffset get_margin() { }`
- `public RectOffset get_padding() { }`
- `public void Draw(Rect position, GUIContent content, bool isHover, bool isActive, bool on, bool hasKeyboardFocus) { }`
- `public void Draw(Rect position, GUIContent content, int controlID, bool on, bool hover) { }`
- `private void Draw(Rect position, GUIContent content, int controlId, bool isHover, bool isActive, bool on, bool hasKeyboardFocus) { }`
- `public static GUIStyle get_none() { }`
- `public override string ToString() { }`
- `private void Internal_Draw_Injected(ref Rect screenRect, GUIContent content, bool isHover, bool isActive, bool on, bool hasKeyboardFocus) { }`
- `private void Internal_Draw2_Injected(ref Rect position, GUIContent content, int controlID, bool on) { }`
- `private static void SetMouseTooltip_Injected(string tooltip, ref Rect screenRect) { }`

## `GUITargetAttribute` (TypeDefIndex 3798)

**字段**

- `internal int displayMask; // 0x10`

**方法**

- `private static int GetGUITargetAttrValue(Type klass, string methodName) { }`

## `GUIUtility` (TypeDefIndex 3799)

**字段**

- `internal static int s_ControlCount; // 0x0`
- `internal static int s_SkinMode; // 0x4`
- `internal static int s_OriginalID; // 0x8`
- `internal static Action takeCapture; // 0x10`
- `internal static Action releaseCapture; // 0x18`
- `internal static Func<int, IntPtr, bool> processEvent; // 0x20`
- `internal static Action cleanupRoots; // 0x28`
- `internal static Func<Exception, bool> endContainerGUIFromException; // 0x30`
- `internal static Action guiChanged; // 0x38`
- `internal static Action<EventType, KeyCode> beforeEventProcessed; // 0x40`
- `private static Event m_Event; // 0x48`
- `internal static Func<bool> s_HasCurrentWindowKeyFocusFunc; // 0x58`

**方法**

- `internal static float get_pixelsPerPoint() { }`
- `internal static int get_guiDepth() { }`
- `internal static bool get_textFieldInput() { }`
- `public static string get_systemCopyBuffer() { }`
- `public static void set_systemCopyBuffer(string value) { }`
- `private static int Internal_GetControlID(int hint, FocusType focusType, Rect rect) { }`
- `public static int GetControlID(int hint, FocusType focusType, Rect rect) { }`
- `internal static void BeginContainerFromOwner(ScriptableObject owner) { }`
- `internal static void BeginContainer(ObjectGUIState objectGUIState) { }`
- `internal static void Internal_EndContainer() { }`
- `internal static int CheckForTabEvent(Event evt) { }`
- `internal static void SetKeyboardControlToFirstControlId() { }`
- `internal static void SetKeyboardControlToLastControlId() { }`
- `internal static bool HasFocusableControls() { }`
- `internal static bool OwnsId(int id) { }`
- `public static Rect AlignRectToDevice(Rect rect, out int widthInPixels, out int heightInPixels) { }`
- `internal static string get_compositionString() { }`
- `internal static void set_imeCompositionMode(IMECompositionMode value) { }`
- `internal static void set_compositionCursorPos(Vector2 value) { }`
- `private static int Internal_GetHotControl() { }`
- `private static int Internal_GetKeyboardControl() { }`
- `private static void Internal_SetHotControl(int value) { }`
- `private static void Internal_SetKeyboardControl(int value) { }`
- `private static object Internal_GetDefaultSkin(int skinMode) { }`
- `private static void Internal_ExitGUI() { }`
- `private static void MarkGUIChanged() { }`
- `public static int GetControlID(int hint, FocusType focus) { }`
- `internal static void set_guiIsExiting(bool value) { }`
- `public static int get_hotControl() { }`
- `public static void set_hotControl(int value) { }`
- `internal static void TakeCapture() { }`
- `internal static void RemoveCapture() { }`
- `public static int get_keyboardControl() { }`
- `public static void set_keyboardControl(int value) { }`
- `internal static bool HasKeyFocus(int controlID) { }`
- `public static void ExitGUI() { }`
- `internal static GUISkin GetDefaultSkin() { }`
- `internal static void ProcessEvent(int instanceID, IntPtr nativeEventPtr, out bool result) { }`
- `internal static void EndContainer() { }`
- `internal static void BeginGUI(int skinMode, int instanceID, int useGUILayout) { }`
- `internal static void DestroyGUI(int instanceID) { }`
- `internal static void EndGUI(int layoutType) { }`
- `internal static bool EndGUIFromException(Exception exception) { }`
- `internal static bool EndContainerGUIFromException(Exception exception) { }`
- `internal static void ResetGlobalState() { }`
- `internal static bool IsExitGUIException(Exception exception) { }`
- `internal static bool ShouldRethrowException(Exception exception) { }`
- `internal static void CheckOnGUI() { }`
- `internal static float RoundToPixelGrid(float v) { }`
- `public static Rect AlignRectToDevice(Rect rect) { }`
- `internal static bool HitTest(Rect rect, Vector2 point, int offset) { }`
- `internal static bool HitTest(Rect rect, Vector2 point, bool isDirectManipulationDevice) { }`
- `private static int Internal_GetControlID_Injected(int hint, FocusType focusType, ref Rect rect) { }`
- `private static void AlignRectToDevice_Injected(ref Rect rect, out int widthInPixels, out int heightInPixels, out Rect ret) { }`
- `private static void set_compositionCursorPos_Injected(ref Vector2 value) { }`

## `ExitGUIException` (TypeDefIndex 3800)

## `GUILayoutEntry` (TypeDefIndex 3801)

**字段**

- `public float minWidth; // 0x10`
- `public float maxWidth; // 0x14`
- `public float minHeight; // 0x18`
- `public float maxHeight; // 0x1C`
- `public Rect rect; // 0x20`
- `public int stretchWidth; // 0x30`
- `public int stretchHeight; // 0x34`
- `public bool consideredForMargin; // 0x38`
- `private GUIStyle m_Style; // 0x40`
- `internal static Rect kDummyRect; // 0x0`
- `protected static int indent; // 0x10`

**方法**

- `public GUIStyle get_style() { }`
- `public void set_style(GUIStyle value) { }`
- `public virtual int get_marginLeft() { }`
- `public virtual int get_marginRight() { }`
- `public virtual int get_marginTop() { }`
- `public virtual int get_marginBottom() { }`
- `public int get_marginHorizontal() { }`
- `public int get_marginVertical() { }`
- `public virtual void CalcWidth() { }`
- `public virtual void CalcHeight() { }`
- `public virtual void SetHorizontal(float x, float width) { }`
- `public virtual void SetVertical(float y, float height) { }`
- `protected virtual void ApplyStyleSettings(GUIStyle style) { }`
- `public virtual void ApplyOptions(GUILayoutOption[] options) { }`
- `public override string ToString() { }`

## `GUILayoutGroup` (TypeDefIndex 3802)

**字段**

- `public List<GUILayoutEntry> entries; // 0x48`
- `public bool isVertical; // 0x50`
- `public bool resetCoords; // 0x51`
- `public float spacing; // 0x54`
- `public bool sameSize; // 0x58`
- `public bool isWindow; // 0x59`
- `public int windowID; // 0x5C`
- `private int m_Cursor; // 0x60`
- `protected int m_StretchableCountX; // 0x64`
- `protected int m_StretchableCountY; // 0x68`
- `protected bool m_UserSpecifiedWidth; // 0x6C`
- `protected bool m_UserSpecifiedHeight; // 0x6D`
- `protected float m_ChildMinWidth; // 0x70`
- `protected float m_ChildMaxWidth; // 0x74`
- `protected float m_ChildMinHeight; // 0x78`
- `protected float m_ChildMaxHeight; // 0x7C`
- `protected int m_MarginLeft; // 0x80`
- `protected int m_MarginRight; // 0x84`
- `protected int m_MarginTop; // 0x88`
- `protected int m_MarginBottom; // 0x8C`
- `private static readonly GUILayoutEntry none; // 0x0`

**方法**

- `public override int get_marginLeft() { }`
- `public override int get_marginRight() { }`
- `public override int get_marginTop() { }`
- `public override int get_marginBottom() { }`
- `public override void ApplyOptions(GUILayoutOption[] options) { }`
- `protected override void ApplyStyleSettings(GUIStyle style) { }`
- `public void ResetCursor() { }`
- `public override void CalcWidth() { }`
- `public override void SetHorizontal(float x, float width) { }`
- `public override void CalcHeight() { }`
- `public override void SetVertical(float y, float height) { }`
- `public override string ToString() { }`

## `GUIScrollGroup` (TypeDefIndex 3803)

**字段**

- `public float calcMinWidth; // 0x90`
- `public float calcMaxWidth; // 0x94`
- `public float calcMinHeight; // 0x98`
- `public float calcMaxHeight; // 0x9C`
- `public float clientWidth; // 0xA0`
- `public float clientHeight; // 0xA4`
- `public bool allowHorizontalScroll; // 0xA8`
- `public bool allowVerticalScroll; // 0xA9`
- `public bool needsHorizontalScrollbar; // 0xAA`
- `public bool needsVerticalScrollbar; // 0xAB`
- `public GUIStyle horizontalScrollbar; // 0xB0`
- `public GUIStyle verticalScrollbar; // 0xB8`

**方法**

- `public override void CalcWidth() { }`
- `public override void SetHorizontal(float x, float width) { }`
- `public override void CalcHeight() { }`
- `public override void SetVertical(float y, float height) { }`

## `ObjectGUIState` (TypeDefIndex 3804)

**字段**

- `internal IntPtr m_Ptr; // 0x10`

**方法**

- `public void Dispose() { }`
- `protected override void Finalize() { }`
- `private void Destroy() { }`
- `private static IntPtr Internal_Create() { }`
- `private static void Internal_Destroy(IntPtr ptr) { }`

## `ScrollViewState` (TypeDefIndex 3805)

## `SliderState` (TypeDefIndex 3806)

## `TextEditOp` (TypeDefIndex 3807)

**字段**

- `public int value__; // 0x0`

## `TextSelectOp` (TypeDefIndex 3808)

**字段**

- `public int value__; // 0x0`

## `TextEditingUtilities` (TypeDefIndex 3809)

**字段**

- `private TextSelectingUtilities m_TextSelectingUtility; // 0x10`
- `private TextHandle m_TextHandle; // 0x18`
- `private int m_CursorIndexSavedState; // 0x20`
- `internal bool isCompositionActive; // 0x24`
- `private bool m_UpdateImeWindowPosition; // 0x25`
- `public bool multiline; // 0x26`
- `private string m_Text; // 0x28`
- `private static Dictionary<Event, TextEditOp> s_KeyEditOps; // 0x0`

**方法**

- `private bool get_hasSelection() { }`
- `internal void set_revealCursor(bool value) { }`
- `private int get_cursorIndex() { }`
- `private void set_cursorIndex(int value) { }`
- `private int get_selectIndex() { }`
- `private void set_selectIndex(int value) { }`
- `public string get_text() { }`
- `public void set_text(string value) { }`
- `public bool UpdateImeState() { }`
- `public bool ShouldUpdateImeWindowPosition() { }`
- `public void SetImeWindowPosition(Vector2 worldPosition) { }`
- `public string GeneratePreviewString(bool richText) { }`
- `public void EnableCursorPreviewState() { }`
- `public void RestoreCursorState() { }`
- `internal bool HandleKeyEvent(Event e) { }`
- `private void PerformOperation(TextEditOp operation) { }`
- `private static void MapKey(string key, TextEditOp action) { }`
- `private void InitKeyActions() { }`
- `public bool DeleteLineBack() { }`
- `public bool DeleteWordBack() { }`
- `public bool DeleteWordForward() { }`
- `public bool Delete() { }`
- `public bool Backspace() { }`
- `public bool DeleteSelection() { }`
- `public void ReplaceSelection(string replace) { }`
- `public void Insert(char c) { }`
- `public bool CanPaste() { }`
- `public bool Cut() { }`
- `public bool Paste() { }`
- `private static string ReplaceNewlinesWithSpaces(string value) { }`
- `internal void OnBlur() { }`
- `internal bool TouchScreenKeyboardShouldBeUsed() { }`

## `TextEditor.DblClickSnapping` (TypeDefIndex 3810)

**字段**

- `public byte value__; // 0x0`

## `TextEditor` (TypeDefIndex 3811)

**字段**

- `public TouchScreenKeyboard keyboardOnScreen; // 0x10`
- `public int controlID; // 0x18`
- `public GUIStyle style; // 0x20`
- `public bool multiline; // 0x28`
- `public bool hasHorizontalCursorPos; // 0x29`
- `public bool isPasswordField; // 0x2A`
- `public Vector2 scrollOffset; // 0x2C`
- `private GUIContent m_Content; // 0x38`
- `private int m_CursorIndex; // 0x40`
- `private int m_SelectIndex; // 0x44`
- `private bool m_RevealCursor; // 0x48`
- `private bool m_MouseDragSelectsWholeWords; // 0x49`
- `private int m_DblClickInitPos; // 0x4C`
- `private TextEditor.DblClickSnapping m_DblClickSnap; // 0x50`
- `private bool m_bJustSelected; // 0x51`
- `private int m_iAltCursorPos; // 0x54`

## `TextSelectingUtilities.CharacterType` (TypeDefIndex 3812)

**字段**

- `public int value__; // 0x0`

## `TextSelectingUtilities.Direction` (TypeDefIndex 3813)

**字段**

- `public int value__; // 0x0`

## `TextSelectingUtilities` (TypeDefIndex 3814)

**字段**

- `public TextEditor.DblClickSnapping dblClickSnap; // 0x10`
- `public int iAltCursorPos; // 0x14`
- `public bool hasHorizontalCursorPos; // 0x18`
- `private bool m_bJustSelected; // 0x19`
- `private bool m_MouseDragSelectsWholeWords; // 0x1A`
- `private int m_DblClickInitPosStart; // 0x1C`
- `private int m_DblClickInitPosEnd; // 0x20`
- `private TextHandle m_TextHandle; // 0x28`
- `private bool m_RevealCursor; // 0x30`
- `private int m_CursorIndex; // 0x34`
- `internal int m_SelectIndex; // 0x38`
- `private static Dictionary<Event, TextSelectOp> s_KeySelectOps; // 0x0`
- `internal Action OnCursorIndexChange; // 0x40`
- `internal Action OnSelectIndexChange; // 0x48`
- `internal Action OnRevealCursorChange; // 0x50`

**方法**

- `public bool get_hasSelection() { }`
- `public bool get_revealCursor() { }`
- `public void set_revealCursor(bool value) { }`
- `private int get_m_CharacterCount() { }`
- `private int get_characterCount() { }`
- `private TextElementInfo[] get_m_TextElementInfos() { }`
- `public int get_cursorIndex() { }`
- `public void set_cursorIndex(int value) { }`
- `internal void SetCursorIndexWithoutNotify(int index) { }`
- `public int get_selectIndex() { }`
- `public void set_selectIndex(int value) { }`
- `internal void SetSelectIndexWithoutNotify(int index) { }`
- `public string get_selectedText() { }`
- `internal bool HandleKeyEvent(Event e) { }`
- `private bool PerformOperation(TextSelectOp operation) { }`
- `private static void MapKey(string key, TextSelectOp action) { }`
- `private void InitKeyActions() { }`
- `public void ClearCursorPos() { }`
- `public void OnFocus(bool selectAll = True) { }`
- `public void SelectAll() { }`
- `public void SelectNone() { }`
- `public void SelectLeft() { }`
- `public void SelectRight() { }`
- `public void SelectUp() { }`
- `public void SelectDown() { }`
- `public void SelectTextEnd() { }`
- `public void SelectTextStart() { }`
- `public void SelectToStartOfNextWord() { }`
- `public void SelectToEndOfPreviousWord() { }`
- `public void SelectWordRight() { }`
- `public void SelectWordLeft() { }`
- `public void SelectGraphicalLineStart() { }`
- `public void SelectGraphicalLineEnd() { }`
- `public void SelectParagraphForward() { }`
- `public void SelectParagraphBackward() { }`
- `public void SelectCurrentWord() { }`
- `public void SelectCurrentParagraph() { }`
- `public void MoveRight() { }`
- `public void MoveLeft() { }`
- `public void MoveUp() { }`
- `public void MoveDown() { }`
- `public void MoveLineStart() { }`
- `public void MoveLineEnd() { }`
- `public void MoveGraphicalLineStart() { }`
- `public void MoveGraphicalLineEnd() { }`
- `public void MoveTextStart() { }`
- `public void MoveTextEnd() { }`
- `public void MoveParagraphForward() { }`
- `public void MoveParagraphBackward() { }`
- `public void MoveWordRight() { }`
- `public void MoveToStartOfNextWord() { }`
- `public void MoveToEndOfPreviousWord() { }`
- `public void MoveWordLeft() { }`
- `public void MouseDragSelectsWholeWords(bool on) { }`
- `public void ExpandSelectGraphicalLineStart() { }`
- `public void ExpandSelectGraphicalLineEnd() { }`
- `public void DblClickSnap(TextEditor.DblClickSnapping snapping) { }`
- `public void SelectToPosition(Vector2 cursorPosition) { }`
- `private int FindNextSeperator(int startPos) { }`
- `private int FindPrevSeperator(int startPos) { }`
- `public int FindStartOfNextWord(int p) { }`
- `public int FindEndOfPreviousWord(int p) { }`
- `private int FindEndOfClassification(int p, TextSelectingUtilities.Direction dir) { }`
- `private int ClampTextIndex(int index) { }`
- `internal int EnsureValidCodePointIndex(int index) { }`
- `private bool IsValidCodePointIndex(int index) { }`
- `private int IndexOfEndOfLine(int startIndex) { }`
- `public int PreviousCodePointIndex(int index) { }`
- `public int NextCodePointIndex(int index) { }`
- `private int GetGraphicalLineStart(int p) { }`
- `private int GetGraphicalLineEnd(int p) { }`
- `public void Copy() { }`
- `private TextSelectingUtilities.CharacterType ClassifyChar(int index) { }`
- `internal static uint ComputeStringHash(string s) { }`

## `jvalue` (TypeDefIndex 3817)

**字段**

- `public bool z; // 0x0`
- `public sbyte b; // 0x0`
- `public char c; // 0x0`
- `public short s; // 0x0`
- `public int i; // 0x0`
- `public long j; // 0x0`
- `public float f; // 0x0`
- `public double d; // 0x0`
- `public IntPtr l; // 0x0`

## `JNINativeMethod` (TypeDefIndex 3818)

**字段**

- `public string name; // 0x0`
- `public string signature; // 0x8`
- `public IntPtr fnPtr; // 0x10`

**方法**

- `public static bool get_debug() { }`
- `public static void set_debug(bool value) { }`
- `public static IntPtr GetConstructorID(IntPtr javaClass) { }`
- `public static IntPtr GetConstructorID(IntPtr javaClass, string signature) { }`
- `public static IntPtr GetMethodID(IntPtr javaClass, string methodName) { }`
- `public static IntPtr GetMethodID(IntPtr javaClass, string methodName, string signature) { }`
- `public static IntPtr GetMethodID(IntPtr javaClass, string methodName, string signature, bool isStatic) { }`
- `public static IntPtr GetFieldID(IntPtr javaClass, string fieldName) { }`
- `public static IntPtr GetFieldID(IntPtr javaClass, string fieldName, string signature) { }`
- `public static IntPtr GetFieldID(IntPtr javaClass, string fieldName, string signature, bool isStatic) { }`
- `public static IntPtr CreateJavaRunnable(AndroidJavaRunnable jrunnable) { }`
- `public static IntPtr CreateJavaProxy(AndroidJavaProxy proxy) { }`
- `public static IntPtr ConvertToJNIArray(Array array) { }`
- `public static jvalue[] CreateJNIArgArray(object[] args) { }`
- `public static void CreateJNIArgArray(object[] args, Span<jvalue> jniArgs) { }`
- `public static void DeleteJNIArgArray(object[] args, jvalue[] jniArgs) { }`
- `public static void DeleteJNIArgArray(object[] args, Span<jvalue> jniArgs) { }`
- `public static IntPtr GetConstructorID(IntPtr jclass, object[] args) { }`
- `public static IntPtr GetMethodID(IntPtr jclass, string methodName, object[] args, bool isStatic) { }`
- `public static string GetSignature(object obj) { }`
- `public static string GetSignature(object[] args) { }`
- `private static IntPtr Box(jvalue val, string boxedClass, string signature) { }`
- `public static IntPtr Box(sbyte value) { }`
- `public static IntPtr Box(short value) { }`
- `public static IntPtr Box(int value) { }`
- `public static IntPtr Box(long value) { }`
- `public static IntPtr Box(float value) { }`
- `public static IntPtr Box(double value) { }`
- `public static IntPtr Box(char value) { }`
- `public static IntPtr Box(bool value) { }`
- `private static IntPtr GetUnboxMethod(IntPtr obj, string methodName, string signature) { }`
- `public static void Unbox(IntPtr obj, out sbyte value) { }`
- `public static void Unbox(IntPtr obj, out short value) { }`
- `public static void Unbox(IntPtr obj, out int value) { }`
- `public static void Unbox(IntPtr obj, out long value) { }`
- `public static void Unbox(IntPtr obj, out float value) { }`
- `public static void Unbox(IntPtr obj, out double value) { }`
- `public static void Unbox(IntPtr obj, out char value) { }`
- `public static void Unbox(IntPtr obj, out bool value) { }`
- `public static IntPtr GetJavaVM() { }`
- `public static int AttachCurrentThread() { }`
- `public static int DetachCurrentThread() { }`
- `public static int GetVersion() { }`
- `public static IntPtr FindClass(string name) { }`
- `public static IntPtr FromReflectedMethod(IntPtr refMethod) { }`
- `public static IntPtr FromReflectedField(IntPtr refField) { }`
- `public static IntPtr ToReflectedMethod(IntPtr clazz, IntPtr methodID, bool isStatic) { }`
- `public static IntPtr ToReflectedField(IntPtr clazz, IntPtr fieldID, bool isStatic) { }`
- `public static IntPtr GetSuperclass(IntPtr clazz) { }`
- `public static bool IsAssignableFrom(IntPtr clazz1, IntPtr clazz2) { }`
- `public static int Throw(IntPtr obj) { }`
- `public static int ThrowNew(IntPtr clazz, string message) { }`
- `public static IntPtr ExceptionOccurred() { }`
- `public static void ExceptionDescribe() { }`
- `public static void ExceptionClear() { }`
- `public static void FatalError(string message) { }`
- `public static int PushLocalFrame(int capacity) { }`
- `public static IntPtr PopLocalFrame(IntPtr ptr) { }`
- `public static IntPtr NewGlobalRef(IntPtr obj) { }`
- `public static void DeleteGlobalRef(IntPtr obj) { }`
- `internal static void QueueDeleteGlobalRef(IntPtr obj) { }`
- `internal static uint GetQueueGlobalRefsCount() { }`
- `public static IntPtr NewWeakGlobalRef(IntPtr obj) { }`
- `public static void DeleteWeakGlobalRef(IntPtr obj) { }`
- `public static IntPtr NewLocalRef(IntPtr obj) { }`
- `public static void DeleteLocalRef(IntPtr obj) { }`
- `public static bool IsSameObject(IntPtr obj1, IntPtr obj2) { }`
- `public static int EnsureLocalCapacity(int capacity) { }`
- `public static IntPtr AllocObject(IntPtr clazz) { }`
- `public static IntPtr NewObject(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static IntPtr NewObject(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static IntPtr NewObjectA(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static IntPtr GetObjectClass(IntPtr obj) { }`
- `public static bool IsInstanceOf(IntPtr obj, IntPtr clazz) { }`
- `public static IntPtr GetMethodID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr GetFieldID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr GetStaticMethodID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr GetStaticFieldID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr NewString(string chars) { }`
- `private static IntPtr NewStringFromStr(string chars) { }`
- `public static IntPtr NewString(char[] chars) { }`
- `public static IntPtr NewStringUTF(string bytes) { }`
- `public static string GetStringChars(IntPtr str) { }`
- `public static int GetStringLength(IntPtr str) { }`
- `public static int GetStringUTFLength(IntPtr str) { }`
- `public static string GetStringUTFChars(IntPtr str) { }`
- `public static string CallStringMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static string CallStringMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static string CallStringMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static IntPtr CallObjectMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static IntPtr CallObjectMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static IntPtr CallObjectMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static int CallIntMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static int CallIntMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static int CallIntMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static bool CallBooleanMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static bool CallBooleanMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static bool CallBooleanMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static short CallShortMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static short CallShortMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static short CallShortMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static byte CallByteMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static sbyte CallSByteMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static sbyte CallSByteMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static sbyte CallSByteMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static char CallCharMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static char CallCharMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static char CallCharMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static float CallFloatMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static float CallFloatMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static float CallFloatMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static double CallDoubleMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static double CallDoubleMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static double CallDoubleMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static long CallLongMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static long CallLongMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static long CallLongMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static void CallVoidMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static void CallVoidMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static void CallVoidMethodUnsafe(IntPtr obj, IntPtr methodID, jvalue* args) { }`
- `public static string GetStringField(IntPtr obj, IntPtr fieldID) { }`
- `public static IntPtr GetObjectField(IntPtr obj, IntPtr fieldID) { }`
- `public static bool GetBooleanField(IntPtr obj, IntPtr fieldID) { }`
- `public static byte GetByteField(IntPtr obj, IntPtr fieldID) { }`
- `public static sbyte GetSByteField(IntPtr obj, IntPtr fieldID) { }`
- `public static char GetCharField(IntPtr obj, IntPtr fieldID) { }`
- `public static short GetShortField(IntPtr obj, IntPtr fieldID) { }`
- `public static int GetIntField(IntPtr obj, IntPtr fieldID) { }`
- `public static long GetLongField(IntPtr obj, IntPtr fieldID) { }`
- `public static float GetFloatField(IntPtr obj, IntPtr fieldID) { }`
- `public static double GetDoubleField(IntPtr obj, IntPtr fieldID) { }`
- `public static void SetStringField(IntPtr obj, IntPtr fieldID, string val) { }`
- `public static void SetObjectField(IntPtr obj, IntPtr fieldID, IntPtr val) { }`
- `public static void SetBooleanField(IntPtr obj, IntPtr fieldID, bool val) { }`
- `public static void SetByteField(IntPtr obj, IntPtr fieldID, byte val) { }`
- `public static void SetSByteField(IntPtr obj, IntPtr fieldID, sbyte val) { }`
- `public static void SetCharField(IntPtr obj, IntPtr fieldID, char val) { }`
- `public static void SetShortField(IntPtr obj, IntPtr fieldID, short val) { }`
- `public static void SetIntField(IntPtr obj, IntPtr fieldID, int val) { }`
- `public static void SetLongField(IntPtr obj, IntPtr fieldID, long val) { }`
- `public static void SetFloatField(IntPtr obj, IntPtr fieldID, float val) { }`
- `public static void SetDoubleField(IntPtr obj, IntPtr fieldID, double val) { }`
- `public static string CallStaticStringMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static string CallStaticStringMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static string CallStaticStringMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static IntPtr CallStaticObjectMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static IntPtr CallStaticObjectMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static IntPtr CallStaticObjectMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static int CallStaticIntMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static int CallStaticIntMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static int CallStaticIntMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static bool CallStaticBooleanMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static bool CallStaticBooleanMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static bool CallStaticBooleanMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static short CallStaticShortMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static short CallStaticShortMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static short CallStaticShortMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static byte CallStaticByteMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static sbyte CallStaticSByteMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static sbyte CallStaticSByteMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static sbyte CallStaticSByteMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static char CallStaticCharMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static char CallStaticCharMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static char CallStaticCharMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static float CallStaticFloatMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static float CallStaticFloatMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static float CallStaticFloatMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static double CallStaticDoubleMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static double CallStaticDoubleMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static double CallStaticDoubleMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static long CallStaticLongMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static long CallStaticLongMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static long CallStaticLongMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static void CallStaticVoidMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static void CallStaticVoidMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static void CallStaticVoidMethodUnsafe(IntPtr clazz, IntPtr methodID, jvalue* args) { }`
- `public static string GetStaticStringField(IntPtr clazz, IntPtr fieldID) { }`
- `public static IntPtr GetStaticObjectField(IntPtr clazz, IntPtr fieldID) { }`
- `public static bool GetStaticBooleanField(IntPtr clazz, IntPtr fieldID) { }`
- `public static byte GetStaticByteField(IntPtr clazz, IntPtr fieldID) { }`
- `public static sbyte GetStaticSByteField(IntPtr clazz, IntPtr fieldID) { }`
- `public static char GetStaticCharField(IntPtr clazz, IntPtr fieldID) { }`
- `public static short GetStaticShortField(IntPtr clazz, IntPtr fieldID) { }`
- `public static int GetStaticIntField(IntPtr clazz, IntPtr fieldID) { }`
- `public static long GetStaticLongField(IntPtr clazz, IntPtr fieldID) { }`
- `public static float GetStaticFloatField(IntPtr clazz, IntPtr fieldID) { }`
- `public static double GetStaticDoubleField(IntPtr clazz, IntPtr fieldID) { }`
- `public static void SetStaticStringField(IntPtr clazz, IntPtr fieldID, string val) { }`
- `public static void SetStaticObjectField(IntPtr clazz, IntPtr fieldID, IntPtr val) { }`
- `public static void SetStaticBooleanField(IntPtr clazz, IntPtr fieldID, bool val) { }`
- `public static void SetStaticByteField(IntPtr clazz, IntPtr fieldID, byte val) { }`
- `public static void SetStaticSByteField(IntPtr clazz, IntPtr fieldID, sbyte val) { }`
- `public static void SetStaticCharField(IntPtr clazz, IntPtr fieldID, char val) { }`
- `public static void SetStaticShortField(IntPtr clazz, IntPtr fieldID, short val) { }`
- `public static void SetStaticIntField(IntPtr clazz, IntPtr fieldID, int val) { }`
- `public static void SetStaticLongField(IntPtr clazz, IntPtr fieldID, long val) { }`
- `public static void SetStaticFloatField(IntPtr clazz, IntPtr fieldID, float val) { }`
- `public static void SetStaticDoubleField(IntPtr clazz, IntPtr fieldID, double val) { }`
- `private static IntPtr ConvertToBooleanArray(bool[] array) { }`
- `public static IntPtr ToBooleanArray(bool[] array) { }`
- `public static IntPtr ToByteArray(byte[] array) { }`
- `public static IntPtr ToSByteArray(sbyte[] array) { }`
- `public static IntPtr ToSByteArray(sbyte* array, int length) { }`
- `public static IntPtr ToCharArray(char[] array) { }`
- `public static IntPtr ToCharArray(char* array, int length) { }`
- `public static IntPtr ToShortArray(short[] array) { }`
- `public static IntPtr ToShortArray(short* array, int length) { }`
- `public static IntPtr ToIntArray(int[] array) { }`
- `public static IntPtr ToIntArray(int* array, int length) { }`
- `public static IntPtr ToLongArray(long[] array) { }`
- `public static IntPtr ToLongArray(long* array, int length) { }`
- `public static IntPtr ToFloatArray(float[] array) { }`
- `public static IntPtr ToFloatArray(float* array, int length) { }`
- `public static IntPtr ToDoubleArray(double[] array) { }`
- `public static IntPtr ToDoubleArray(double* array, int length) { }`
- `public static IntPtr ToObjectArray(IntPtr* array, int length, IntPtr arrayClass) { }`
- `public static IntPtr ToObjectArray(IntPtr[] array, IntPtr arrayClass) { }`
- `public static IntPtr ToObjectArray(IntPtr[] array) { }`
- `public static bool[] FromBooleanArray(IntPtr array) { }`
- `public static byte[] FromByteArray(IntPtr array) { }`
- `public static sbyte[] FromSByteArray(IntPtr array) { }`
- `public static char[] FromCharArray(IntPtr array) { }`
- `public static short[] FromShortArray(IntPtr array) { }`
- `public static int[] FromIntArray(IntPtr array) { }`
- `public static long[] FromLongArray(IntPtr array) { }`
- `public static float[] FromFloatArray(IntPtr array) { }`
- `public static double[] FromDoubleArray(IntPtr array) { }`
- `public static IntPtr[] FromObjectArray(IntPtr array) { }`
- `public static int GetArrayLength(IntPtr array) { }`
- `public static IntPtr NewBooleanArray(int size) { }`
- `public static IntPtr NewByteArray(int size) { }`
- `public static IntPtr NewSByteArray(int size) { }`
- `public static IntPtr NewCharArray(int size) { }`
- `public static IntPtr NewShortArray(int size) { }`
- `public static IntPtr NewIntArray(int size) { }`
- `public static IntPtr NewLongArray(int size) { }`
- `public static IntPtr NewFloatArray(int size) { }`
- `public static IntPtr NewDoubleArray(int size) { }`
- `public static IntPtr NewObjectArray(int size, IntPtr clazz, IntPtr obj) { }`
- `public static bool GetBooleanArrayElement(IntPtr array, int index) { }`
- `public static byte GetByteArrayElement(IntPtr array, int index) { }`
- `public static sbyte GetSByteArrayElement(IntPtr array, int index) { }`
- `public static char GetCharArrayElement(IntPtr array, int index) { }`
- `public static short GetShortArrayElement(IntPtr array, int index) { }`
- `public static int GetIntArrayElement(IntPtr array, int index) { }`
- `public static long GetLongArrayElement(IntPtr array, int index) { }`
- `public static float GetFloatArrayElement(IntPtr array, int index) { }`
- `public static double GetDoubleArrayElement(IntPtr array, int index) { }`
- `public static IntPtr GetObjectArrayElement(IntPtr array, int index) { }`
- `public static void SetBooleanArrayElement(IntPtr array, int index, byte val) { }`
- `public static void SetBooleanArrayElement(IntPtr array, int index, bool val) { }`
- `public static void SetByteArrayElement(IntPtr array, int index, sbyte val) { }`
- `public static void SetSByteArrayElement(IntPtr array, int index, sbyte val) { }`
- `public static void SetCharArrayElement(IntPtr array, int index, char val) { }`
- `public static void SetShortArrayElement(IntPtr array, int index, short val) { }`
- `public static void SetIntArrayElement(IntPtr array, int index, int val) { }`
- `public static void SetLongArrayElement(IntPtr array, int index, long val) { }`
- `public static void SetFloatArrayElement(IntPtr array, int index, float val) { }`
- `public static void SetDoubleArrayElement(IntPtr array, int index, double val) { }`
- `public static void SetObjectArrayElement(IntPtr array, int index, IntPtr obj) { }`
- `public static IntPtr NewDirectByteBuffer(byte* buffer, long capacity) { }`
- `public static IntPtr NewDirectByteBuffer(NativeArray<byte> buffer) { }`
- `public static IntPtr NewDirectByteBuffer(NativeArray<sbyte> buffer) { }`
- `public static long GetDirectBufferCapacity(IntPtr buffer) { }`
- `public static NativeArray<byte> GetDirectByteBuffer(IntPtr buffer) { }`
- `public static NativeArray<sbyte> GetDirectSByteBuffer(IntPtr buffer) { }`
- `public static int RegisterNatives(IntPtr clazz, JNINativeMethod[] methods) { }`
- `private static IntPtr RegisterNativesAllocate(int length) { }`
- `private static void RegisterNativesSet(IntPtr natives, int idx, string name, string signature, IntPtr fnPtr) { }`
- `private static int RegisterNativesAndFree(IntPtr clazz, IntPtr natives, int n) { }`
- `public static int UnregisterNatives(IntPtr clazz) { }`

## `AndroidJNISafe` (TypeDefIndex 3821)

**方法**

- `public static void CheckException() { }`
- `public static void QueueDeleteGlobalRef(IntPtr globalref) { }`
- `public static void DeleteWeakGlobalRef(IntPtr globalref) { }`
- `public static void DeleteLocalRef(IntPtr localref) { }`
- `public static IntPtr NewString(string chars) { }`
- `public static string GetStringChars(IntPtr str) { }`
- `public static IntPtr GetObjectClass(IntPtr ptr) { }`
- `public static IntPtr GetStaticMethodID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr GetMethodID(IntPtr obj, string name, string sig) { }`
- `public static IntPtr GetFieldID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr GetStaticFieldID(IntPtr clazz, string name, string sig) { }`
- `public static IntPtr FromReflectedMethod(IntPtr refMethod) { }`
- `public static IntPtr FindClass(string name) { }`
- `public static IntPtr NewObject(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static void SetStaticObjectField(IntPtr clazz, IntPtr fieldID, IntPtr val) { }`
- `public static void SetStaticStringField(IntPtr clazz, IntPtr fieldID, string val) { }`
- `public static void SetStaticCharField(IntPtr clazz, IntPtr fieldID, char val) { }`
- `public static void SetStaticDoubleField(IntPtr clazz, IntPtr fieldID, double val) { }`
- `public static void SetStaticFloatField(IntPtr clazz, IntPtr fieldID, float val) { }`
- `public static void SetStaticLongField(IntPtr clazz, IntPtr fieldID, long val) { }`
- `public static void SetStaticShortField(IntPtr clazz, IntPtr fieldID, short val) { }`
- `public static void SetStaticSByteField(IntPtr clazz, IntPtr fieldID, sbyte val) { }`
- `public static void SetStaticBooleanField(IntPtr clazz, IntPtr fieldID, bool val) { }`
- `public static void SetStaticIntField(IntPtr clazz, IntPtr fieldID, int val) { }`
- `public static IntPtr GetStaticObjectField(IntPtr clazz, IntPtr fieldID) { }`
- `public static string GetStaticStringField(IntPtr clazz, IntPtr fieldID) { }`
- `public static char GetStaticCharField(IntPtr clazz, IntPtr fieldID) { }`
- `public static double GetStaticDoubleField(IntPtr clazz, IntPtr fieldID) { }`
- `public static float GetStaticFloatField(IntPtr clazz, IntPtr fieldID) { }`
- `public static long GetStaticLongField(IntPtr clazz, IntPtr fieldID) { }`
- `public static short GetStaticShortField(IntPtr clazz, IntPtr fieldID) { }`
- `public static sbyte GetStaticSByteField(IntPtr clazz, IntPtr fieldID) { }`
- `public static bool GetStaticBooleanField(IntPtr clazz, IntPtr fieldID) { }`
- `public static int GetStaticIntField(IntPtr clazz, IntPtr fieldID) { }`
- `public static void CallStaticVoidMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static IntPtr CallStaticObjectMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static IntPtr CallStaticObjectMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static string CallStaticStringMethod(IntPtr clazz, IntPtr methodID, jvalue[] args) { }`
- `public static string CallStaticStringMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static char CallStaticCharMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static double CallStaticDoubleMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static float CallStaticFloatMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static long CallStaticLongMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static short CallStaticShortMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static sbyte CallStaticSByteMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static bool CallStaticBooleanMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static int CallStaticIntMethod(IntPtr clazz, IntPtr methodID, Span<jvalue> args) { }`
- `public static void SetObjectField(IntPtr obj, IntPtr fieldID, IntPtr val) { }`
- `public static void SetStringField(IntPtr obj, IntPtr fieldID, string val) { }`
- `public static void SetCharField(IntPtr obj, IntPtr fieldID, char val) { }`
- `public static void SetDoubleField(IntPtr obj, IntPtr fieldID, double val) { }`
- `public static void SetFloatField(IntPtr obj, IntPtr fieldID, float val) { }`
- `public static void SetLongField(IntPtr obj, IntPtr fieldID, long val) { }`
- `public static void SetShortField(IntPtr obj, IntPtr fieldID, short val) { }`
- `public static void SetSByteField(IntPtr obj, IntPtr fieldID, sbyte val) { }`
- `public static void SetBooleanField(IntPtr obj, IntPtr fieldID, bool val) { }`
- `public static void SetIntField(IntPtr obj, IntPtr fieldID, int val) { }`
- `public static IntPtr GetObjectField(IntPtr obj, IntPtr fieldID) { }`
- `public static string GetStringField(IntPtr obj, IntPtr fieldID) { }`
- `public static char GetCharField(IntPtr obj, IntPtr fieldID) { }`
- `public static double GetDoubleField(IntPtr obj, IntPtr fieldID) { }`
- `public static float GetFloatField(IntPtr obj, IntPtr fieldID) { }`
- `public static long GetLongField(IntPtr obj, IntPtr fieldID) { }`
- `public static short GetShortField(IntPtr obj, IntPtr fieldID) { }`
- `public static sbyte GetSByteField(IntPtr obj, IntPtr fieldID) { }`
- `public static bool GetBooleanField(IntPtr obj, IntPtr fieldID) { }`
- `public static int GetIntField(IntPtr obj, IntPtr fieldID) { }`
- `public static void CallVoidMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static IntPtr CallObjectMethod(IntPtr obj, IntPtr methodID, jvalue[] args) { }`
- `public static IntPtr CallObjectMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static string CallStringMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static char CallCharMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static double CallDoubleMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static float CallFloatMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static long CallLongMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static short CallShortMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static sbyte CallSByteMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static bool CallBooleanMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static int CallIntMethod(IntPtr obj, IntPtr methodID, Span<jvalue> args) { }`
- `public static char[] FromCharArray(IntPtr array) { }`
- `public static double[] FromDoubleArray(IntPtr array) { }`
- `public static float[] FromFloatArray(IntPtr array) { }`
- `public static long[] FromLongArray(IntPtr array) { }`
- `public static short[] FromShortArray(IntPtr array) { }`
- `public static byte[] FromByteArray(IntPtr array) { }`
- `public static sbyte[] FromSByteArray(IntPtr array) { }`
- `public static bool[] FromBooleanArray(IntPtr array) { }`
- `public static int[] FromIntArray(IntPtr array) { }`
- `public static IntPtr ToObjectArray(IntPtr[] array, IntPtr type) { }`
- `public static IntPtr ToCharArray(char[] array) { }`
- `public static IntPtr ToDoubleArray(double[] array) { }`
- `public static IntPtr ToFloatArray(float[] array) { }`
- `public static IntPtr ToLongArray(long[] array) { }`
- `public static IntPtr ToShortArray(short[] array) { }`
- `public static IntPtr ToByteArray(byte[] array) { }`
- `public static IntPtr ToSByteArray(sbyte[] array) { }`
- `public static IntPtr ToBooleanArray(bool[] array) { }`
- `public static IntPtr ToIntArray(int[] array) { }`
- `public static IntPtr GetObjectArrayElement(IntPtr array, int index) { }`
- `public static int GetArrayLength(IntPtr array) { }`

## `AndroidJavaRunnable` (TypeDefIndex 3822)

**方法**

- `public virtual void Invoke() { }`

## `AndroidJavaException` (TypeDefIndex 3823)

**字段**

- `private string mJavaStackTrace; // 0x90`

**方法**

- `public override string get_StackTrace() { }`

## `GlobalJavaObjectRef` (TypeDefIndex 3824)

**字段**

- `private bool m_disposed; // 0x10`
- `protected IntPtr m_jobject; // 0x18`

**方法**

- `protected override void Finalize() { }`
- `public static IntPtr op_Implicit(GlobalJavaObjectRef obj) { }`
- `public void Dispose() { }`

## `AndroidJavaRunnableProxy` (TypeDefIndex 3825)

**字段**

- `private AndroidJavaRunnable mRunnable; // 0x20`

**方法**

- `public void run() { }`
- `public override IntPtr Invoke(string methodName, IntPtr javaArgs) { }`

## `AndroidJavaProxy` (TypeDefIndex 3826)

**字段**

- `public readonly AndroidJavaClass javaInterface; // 0x10`
- `internal IntPtr proxyObject; // 0x18`
- `private static readonly GlobalJavaObjectRef s_JavaLangSystemClass; // 0x0`
- `private static readonly IntPtr s_HashCodeMethodID; // 0x8`

**方法**

- `protected override void Finalize() { }`
- `public virtual AndroidJavaObject Invoke(string methodName, object[] args) { }`
- `public virtual AndroidJavaObject Invoke(string methodName, AndroidJavaObject[] javaArgs) { }`
- `public virtual IntPtr Invoke(string methodName, IntPtr javaArgs) { }`
- `public virtual bool equals(AndroidJavaObject obj) { }`
- `public virtual int hashCode() { }`
- `public virtual string toString() { }`
- `internal AndroidJavaObject GetProxyObject() { }`
- `internal IntPtr GetRawProxy() { }`

## `AndroidJavaObject` (TypeDefIndex 3827)

**字段**

- `private static bool enableDebugPrints; // 0x0`
- `internal GlobalJavaObjectRef m_jobject; // 0x10`
- `internal GlobalJavaObjectRef m_jclass; // 0x18`

**方法**

- `public void Dispose() { }`
- `public void Call(string methodName, object[] args) { }`
- `public void Call(IntPtr methodID, object[] args) { }`
- `public void CallStatic(string methodName, object[] args) { }`
- `public void CallStatic(IntPtr methodID, object[] args) { }`
- `public IntPtr GetRawObject() { }`
- `public IntPtr GetRawClass() { }`
- `public AndroidJavaObject CloneReference() { }`
- `protected void DebugPrint(string msg) { }`
- `protected void DebugPrint(string call, string methodName, string signature, object[] args) { }`
- `private void _AndroidJavaObject(string className, object[] args) { }`
- `private void _AndroidJavaObject(IntPtr constructorID, object[] args) { }`
- `protected override void Finalize() { }`
- `protected virtual void Dispose(bool disposing) { }`
- `protected void _Call(string methodName, object[] args) { }`
- `protected void _Call(IntPtr methodID, object[] args) { }`
- `protected void _CallStatic(string methodName, object[] args) { }`
- `protected void _CallStatic(IntPtr methodID, object[] args) { }`
- `internal static AndroidJavaObject AndroidJavaObjectDeleteLocalRef(IntPtr jobject) { }`
- `internal static AndroidJavaClass AndroidJavaClassDeleteLocalRef(IntPtr jclass) { }`
- `protected IntPtr _GetRawObject() { }`
- `protected IntPtr _GetRawClass() { }`

## `AndroidJavaClass` (TypeDefIndex 3828)

**方法**

- `private void _AndroidJavaClass(string className) { }`

## `AndroidReflection` (TypeDefIndex 3829)

**字段**

- `private static readonly GlobalJavaObjectRef s_ReflectionHelperClass; // 0x0`
- `private static readonly IntPtr s_ReflectionHelperGetConstructorID; // 0x8`
- `private static readonly IntPtr s_ReflectionHelperGetMethodID; // 0x10`
- `private static readonly IntPtr s_ReflectionHelperGetFieldID; // 0x18`
- `private static readonly IntPtr s_ReflectionHelperGetFieldSignature; // 0x20`
- `private static readonly IntPtr s_ReflectionHelperNewProxyInstance; // 0x28`
- `private static readonly IntPtr s_ReflectionHelperCeateInvocationError; // 0x30`
- `private static readonly IntPtr s_FieldGetDeclaringClass; // 0x38`

**方法**

- `public static bool IsPrimitive(Type t) { }`
- `public static bool IsAssignableFrom(Type t, Type from) { }`
- `private static IntPtr GetStaticMethodID(string clazz, string methodName, string signature) { }`
- `private static IntPtr GetMethodID(string clazz, string methodName, string signature) { }`
- `public static IntPtr GetConstructorMember(IntPtr jclass, string signature) { }`
- `public static IntPtr GetMethodMember(IntPtr jclass, string methodName, string signature, bool isStatic) { }`
- `public static IntPtr GetFieldMember(IntPtr jclass, string fieldName, string signature, bool isStatic) { }`
- `public static IntPtr GetFieldClass(IntPtr field) { }`
- `public static string GetFieldSignature(IntPtr field) { }`
- `public static IntPtr NewProxyInstance(IntPtr player, IntPtr delegateHandle, IntPtr interfaze) { }`
- `internal static IntPtr CreateInvocationError(Exception ex, bool methodNotFound) { }`

## `_AndroidJNIHelper` (TypeDefIndex 3830)

**方法**

- `public static IntPtr CreateJavaProxy(IntPtr player, IntPtr delegateHandle, AndroidJavaProxy proxy) { }`
- `public static IntPtr CreateJavaRunnable(AndroidJavaRunnable jrunnable) { }`
- `public static IntPtr InvokeJavaProxyMethod(AndroidJavaProxy proxy, IntPtr jmethodName, IntPtr jargs) { }`
- `public static void CreateJNIArgArray(object[] args, Span<jvalue> ret) { }`
- `public static object UnboxArray(AndroidJavaObject obj) { }`
- `public static object Unbox(AndroidJavaObject obj) { }`
- `public static AndroidJavaObject Box(object obj) { }`
- `public static void DeleteJNIArgArray(object[] args, Span<jvalue> jniArgs) { }`
- `public static IntPtr ConvertToJNIArray(Array array) { }`
- `public static IntPtr GetConstructorID(IntPtr jclass, object[] args) { }`
- `public static IntPtr GetMethodID(IntPtr jclass, string methodName, object[] args, bool isStatic) { }`
- `public static IntPtr GetConstructorID(IntPtr jclass, string signature) { }`
- `public static IntPtr GetMethodID(IntPtr jclass, string methodName, string signature, bool isStatic) { }`
- `private static IntPtr GetMethodIDFallback(IntPtr jclass, string methodName, string signature, bool isStatic) { }`
- `public static IntPtr GetFieldID(IntPtr jclass, string fieldName, string signature, bool isStatic) { }`
- `public static string GetSignature(object obj) { }`
- `public static string GetSignature(object[] args) { }`
- `public static IntPtr get_UnityPlayerRaw() { }`

## `AndroidAssetPackStatus` (TypeDefIndex 3832)

**字段**

- `public int value__; // 0x0`

## `AndroidAssetPackError` (TypeDefIndex 3833)

**字段**

- `public int value__; // 0x0`

## `AndroidAssetPackInfo` (TypeDefIndex 3834)

## `AndroidAssetPackState` (TypeDefIndex 3835)

## `AndroidAssetPackUseMobileDataRequestResult` (TypeDefIndex 3836)

## `AndroidAssetPacks.AssetPackManagerDownloadStatusCallback` (TypeDefIndex 3837)

**字段**

- `private Action<AndroidAssetPackInfo> m_Callback; // 0x20`
- `private string[] m_AssetPacks; // 0x28`

**方法**

- `private void onStatusUpdate(string assetPackName, int assetPackStatus, long assetPackSize, long assetPackBytesDownloaded, int assetPackTransferProgress, int assetPackErrorCode) { }`

## `AndroidAssetPacks.AssetPackManagerMobileDataConfirmationCallback` (TypeDefIndex 3838)

**字段**

- `private Action<AndroidAssetPackUseMobileDataRequestResult> m_Callback; // 0x20`

**方法**

- `private void onMobileDataConfirmationResult(bool allowed) { }`

## `AndroidAssetPacks.AssetPackManagerStatusQueryCallback` (TypeDefIndex 3839)

**字段**

- `private Action<ulong, AndroidAssetPackState[]> m_Callback; // 0x20`
- `private List<string> m_AssetPackNames; // 0x28`
- `private List<AndroidAssetPackState> m_States; // 0x30`
- `private long m_Size; // 0x38`
- `private static AndroidJavaObject s_JavaPlayAssetDeliveryWrapper; // 0x0`
- `private static bool s_ApiMissing; // 0x8`

**方法**

- `private void onStatusResult(long totalBytes, string[] assetPackNames, int[] assetPackStatuses, int[] assetPackErrorCodes) { }`
- `private static AndroidJavaObject GetAssetPackManager() { }`

## `PermissionCallbacks` (TypeDefIndex 3841)

**字段**

- `private Action<string> PermissionGranted; // 0x20`
- `private Action<string> PermissionDenied; // 0x28`
- `private Action<string> PermissionDeniedAndDontAskAgain; // 0x30`

**方法**

- `public void add_PermissionGranted(Action<string> value) { }`
- `public void remove_PermissionGranted(Action<string> value) { }`
- `public void add_PermissionDenied(Action<string> value) { }`
- `public void remove_PermissionDenied(Action<string> value) { }`
- `public void add_PermissionDeniedAndDontAskAgain(Action<string> value) { }`
- `public void remove_PermissionDeniedAndDontAskAgain(Action<string> value) { }`
- `private void onPermissionGranted(string permissionName) { }`
- `private void onPermissionDenied(string permissionName) { }`
- `private void onPermissionDeniedAndDontAskAgain(string permissionName) { }`

## `CreatePropertyAttribute` (TypeDefIndex 3844)

## `DontCreatePropertyAttribute` (TypeDefIndex 3845)

## `PropertyGetter` (TypeDefIndex 3846)

**方法**

- `public virtual TValue Invoke(ref TContainer container) { }`

## `PropertySetter` (TypeDefIndex 3847)

**方法**

- `public virtual void Invoke(ref TContainer container, TValue value) { }`

## `DelegateProperty` (TypeDefIndex 3848)

**字段**

- `private readonly PropertyGetter<TContainer, TValue> m_Getter; // 0x0`
- `private readonly PropertySetter<TContainer, TValue> m_Setter; // 0x0`

**方法**

- `public override string get_Name() { }`

## `IProperty` (TypeDefIndex 3849)

## `IProperty` (TypeDefIndex 3850)

## `Property` (TypeDefIndex 3851)

**字段**

- `private List<Attribute> m_Attributes; // 0x0`

**方法**

- `public Type DeclaredValueType() { }`
- `protected void AddAttribute(Attribute attribute) { }`
- `protected void AddAttributes(IEnumerable<Attribute> attributes) { }`

## `IMemberInfo` (TypeDefIndex 3852)

## `FieldMember` (TypeDefIndex 3853)

**字段**

- `internal readonly FieldInfo m_FieldInfo; // 0x0`

**方法**

- `public string get_Name() { }`
- `public bool get_IsReadOnly() { }`
- `public Type get_ValueType() { }`
- `public IEnumerable<Attribute> GetCustomAttributes() { }`

## `PropertyMember` (TypeDefIndex 3854)

**字段**

- `internal readonly PropertyInfo m_PropertyInfo; // 0x0`

**方法**

- `public string get_Name() { }`
- `public bool get_IsReadOnly() { }`
- `public Type get_ValueType() { }`
- `public IEnumerable<Attribute> GetCustomAttributes() { }`

## `ReflectedMemberProperty.GetStructValueAction` (TypeDefIndex 3855)

**方法**

- `public virtual TValue Invoke(ref TContainer container) { }`

## `ReflectedMemberProperty.SetStructValueAction` (TypeDefIndex 3856)

**方法**

- `public virtual void Invoke(ref TContainer container, TValue value) { }`

## `ReflectedMemberProperty.GetClassValueAction` (TypeDefIndex 3857)

**方法**

- `public virtual TValue Invoke(TContainer container) { }`

## `ReflectedMemberProperty.SetClassValueAction` (TypeDefIndex 3858)

**方法**

- `public virtual void Invoke(TContainer container, TValue value) { }`

## `ReflectedMemberProperty` (TypeDefIndex 3859)

**字段**

- `private readonly IMemberInfo m_Info; // 0x0`
- `private readonly bool m_IsStructContainerType; // 0x0`
- `private ReflectedMemberProperty.GetStructValueAction<TContainer, TValue> m_GetStructValueAction; // 0x0`
- `private ReflectedMemberProperty.SetStructValueAction<TContainer, TValue> m_SetStructValueAction; // 0x0`
- `private ReflectedMemberProperty.GetClassValueAction<TContainer, TValue> m_GetClassValueAction; // 0x0`
- `private ReflectedMemberProperty.SetClassValueAction<TContainer, TValue> m_SetClassValueAction; // 0x0`

**方法**

- `public override string get_Name() { }`

## `ArrayPropertyBag` (TypeDefIndex 3860)

**方法**

- `protected override InstantiationKind get_InstantiationKind() { }`
- `protected override TElement[] InstantiateWithCount(int count) { }`
- `protected override TElement[] Instantiate() { }`

## `ContainerPropertyBag` (TypeDefIndex 3861)

**字段**

- `private readonly List<IProperty<TContainer>> m_PropertiesList; // 0x0`
- `private readonly Dictionary<string, IProperty<TContainer>> m_PropertiesHash; // 0x0`

**方法**

- `public bool TryGetProperty(ref TContainer container, string name, out IProperty<TContainer> property) { }`

## `DictionaryPropertyBag` (TypeDefIndex 3862)

**方法**

- `protected override InstantiationKind get_InstantiationKind() { }`
- `protected override Dictionary<TKey, TValue> Instantiate() { }`

## `HashSetPropertyBag` (TypeDefIndex 3863)

**方法**

- `protected override InstantiationKind get_InstantiationKind() { }`
- `protected override HashSet<TElement> Instantiate() { }`

## `IPropertyBag` (TypeDefIndex 3864)

## `IPropertyBag` (TypeDefIndex 3865)

## `IndexedCollectionPropertyBag.ListElementProperty` (TypeDefIndex 3866)

**字段**

- `internal int m_Index; // 0x0`

**方法**

- `public int get_Index() { }`
- `public override string get_Name() { }`

## `IndexedCollectionPropertyBag` (TypeDefIndex 3867)

**字段**

- `private readonly IndexedCollectionPropertyBag.ListElementProperty<TList, TElement> m_Property; // 0x0`

**方法**

- `protected virtual TList InstantiateWithCount(int count) { }`

## `KeyValueCollectionPropertyBag.KeyValuePairProperty` (TypeDefIndex 3868)

**方法**

- `public override string get_Name() { }`
- `public TKey get_Key() { }`

## `KeyValueCollectionPropertyBag` (TypeDefIndex 3869)

**字段**

- `private readonly KeyValueCollectionPropertyBag.KeyValuePairProperty<TDictionary, TKey, TValue> m_KeyValuePairProperty; // 0x0`

## `KeyValuePairPropertyBag.` (TypeDefIndex 3870)

## `KeyValuePairPropertyBag` (TypeDefIndex 3871)

**字段**

- `private static readonly DelegateProperty<KeyValuePair<TKey, TValue>, TKey> s_KeyProperty; // 0x0`
- `private static readonly DelegateProperty<KeyValuePair<TKey, TValue>, TValue> s_ValueProperty; // 0x0`

## `ListPropertyBag` (TypeDefIndex 3872)

**方法**

- `protected override InstantiationKind get_InstantiationKind() { }`
- `protected override List<TElement> InstantiateWithCount(int count) { }`
- `protected override List<TElement> Instantiate() { }`

## `PropertyBag` (TypeDefIndex 3874)

**方法**

- `public void Accept(ITypeVisitor visitor) { }`
- `protected virtual InstantiationKind get_InstantiationKind() { }`
- `protected virtual TContainer Instantiate() { }`

## `SetPropertyBagBase.SetElementProperty` (TypeDefIndex 3875)

**字段**

- `internal TElement m_Value; // 0x0`

**方法**

- `public override string get_Name() { }`

## `SetPropertyBagBase` (TypeDefIndex 3876)

**字段**

- `private readonly SetPropertyBagBase.SetElementProperty<TSet, TElement> m_Property; // 0x0`

## `ITypeVisitor` (TypeDefIndex 3877)

**方法**

- `public static bool IsContainer(Type type) { }`
- `public static bool get_IsValueType() { }`
- `public static bool get_IsPrimitive() { }`
- `public static bool get_IsInterface() { }`
- `public static bool get_IsAbstract() { }`
- `public static bool get_IsArray() { }`
- `public static bool get_IsEnum() { }`
- `public static bool get_IsNullable() { }`
- `public static bool get_IsObject() { }`
- `public static bool get_IsString() { }`
- `public static bool get_IsContainer() { }`
- `public static bool get_CanBeNull() { }`
- `public static bool get_IsAbstractOrInterface() { }`

## `InstantiationKind` (TypeDefIndex 3880)

**字段**

- `public int value__; // 0x0`

## `IConstructor` (TypeDefIndex 3881)

## `IConstructor` (TypeDefIndex 3882)

## `IConstructorWithCount` (TypeDefIndex 3883)

## `TypeUtility.ITypeConstructor` (TypeDefIndex 3884)

## `TypeUtility.ITypeConstructor` (TypeDefIndex 3885)

## `TypeUtility.TypeConstructor` (TypeDefIndex 3886)

**字段**

- `private Func<T> m_ExplicitConstructor; // 0x0`
- `private Func<T> m_ImplicitConstructor; // 0x0`
- `private IConstructor<T> m_OverrideConstructor; // 0x0`

**方法**

- `private void SetImplicitConstructor() { }`
- `private static T CreateValueTypeInstance() { }`
- `private static T CreateScriptableObjectInstance() { }`
- `private static T CreateClassInstance() { }`
- `public void SetExplicitConstructor(Func<T> constructor) { }`

## `TypeUtility.NonConstructable` (TypeDefIndex 3887)

**方法**

- `public object Instantiate() { }`

## `TypeUtility.Cache` (TypeDefIndex 3888)

**字段**

- `public static TypeUtility.ITypeConstructor<T> TypeConstructor; // 0x0`

## `TypeUtility.TypeConstructorVisitor` (TypeDefIndex 3889)

**字段**

- `public TypeUtility.ITypeConstructor TypeConstructor; // 0x10`

## `TypeUtility.` (TypeDefIndex 3890)

**字段**

- `private static readonly ConcurrentDictionary<Type, TypeUtility.ITypeConstructor> s_TypeConstructors; // 0x0`
- `private static readonly MethodInfo s_CreateTypeConstructor; // 0x8`
- `private static readonly ConcurrentDictionary<Type, string> s_CachedResolvedName; // 0x10`
- `private static readonly ObjectPool<StringBuilder> s_Builders; // 0x18`
- `private static readonly object syncedPoolObject; // 0x20`

**方法**

- `public static string GetTypeDisplayName(Type type) { }`
- `private static string GetTypeDisplayName(Type type, IReadOnlyList<Type> args, ref int argIndex) { }`
- `public static Type GetRootType(Type type) { }`
- `private static TypeUtility.ITypeConstructor CreateTypeConstructor(Type type) { }`
- `private static TypeUtility.ITypeConstructor GetTypeConstructor(Type type) { }`
- `public static bool CanBeInstantiated(Type type) { }`
- `private static void CheckIsAssignableFrom(Type type, Type derivedType) { }`
- `private static void CheckCanBeInstantiated(TypeUtility.ITypeConstructor constructor, Type type) { }`

## `IAttributes` (TypeDefIndex 3892)

**方法**

- `internal static void Initialize() { }`

## `ColorPropertyBag.RProperty` (TypeDefIndex 3894)

**方法**

- `public override string get_Name() { }`

## `ColorPropertyBag.GProperty` (TypeDefIndex 3895)

**方法**

- `public override string get_Name() { }`

## `ColorPropertyBag.BProperty` (TypeDefIndex 3896)

**方法**

- `public override string get_Name() { }`

## `ColorPropertyBag.AProperty` (TypeDefIndex 3897)

**方法**

- `public override string get_Name() { }`

## `ColorPropertyBag` (TypeDefIndex 3898)

## `Vector2PropertyBag.XProperty` (TypeDefIndex 3899)

**方法**

- `public override string get_Name() { }`

## `Vector2PropertyBag.YProperty` (TypeDefIndex 3900)

**方法**

- `public override string get_Name() { }`

## `Vector2PropertyBag` (TypeDefIndex 3901)

## `Vector3PropertyBag.XProperty` (TypeDefIndex 3902)

**方法**

- `public override string get_Name() { }`

## `Vector3PropertyBag.YProperty` (TypeDefIndex 3903)

**方法**

- `public override string get_Name() { }`

## `Vector3PropertyBag.ZProperty` (TypeDefIndex 3904)

**方法**

- `public override string get_Name() { }`

## `Vector3PropertyBag` (TypeDefIndex 3905)

## `Vector4PropertyBag.XProperty` (TypeDefIndex 3906)

**方法**

- `public override string get_Name() { }`

## `Vector4PropertyBag.YProperty` (TypeDefIndex 3907)

**方法**

- `public override string get_Name() { }`

## `Vector4PropertyBag.ZProperty` (TypeDefIndex 3908)

**方法**

- `public override string get_Name() { }`

## `Vector4PropertyBag.WProperty` (TypeDefIndex 3909)

**方法**

- `public override string get_Name() { }`

## `Vector4PropertyBag` (TypeDefIndex 3910)

## `Vector2IntPropertyBag.XProperty` (TypeDefIndex 3911)

**方法**

- `public override string get_Name() { }`

## `Vector2IntPropertyBag.YProperty` (TypeDefIndex 3912)

**方法**

- `public override string get_Name() { }`

## `Vector2IntPropertyBag` (TypeDefIndex 3913)

## `Vector3IntPropertyBag.XProperty` (TypeDefIndex 3914)

**方法**

- `public override string get_Name() { }`

## `Vector3IntPropertyBag.YProperty` (TypeDefIndex 3915)

**方法**

- `public override string get_Name() { }`

## `Vector3IntPropertyBag.ZProperty` (TypeDefIndex 3916)

**方法**

- `public override string get_Name() { }`

## `Vector3IntPropertyBag` (TypeDefIndex 3917)

## `RectPropertyBag.XProperty` (TypeDefIndex 3918)

**方法**

- `public override string get_Name() { }`

## `RectPropertyBag.YProperty` (TypeDefIndex 3919)

**方法**

- `public override string get_Name() { }`

## `RectPropertyBag.WidthProperty` (TypeDefIndex 3920)

**方法**

- `public override string get_Name() { }`

## `RectPropertyBag.HeightProperty` (TypeDefIndex 3921)

**方法**

- `public override string get_Name() { }`

## `RectPropertyBag` (TypeDefIndex 3922)

## `RectIntPropertyBag.XProperty` (TypeDefIndex 3923)

**方法**

- `public override string get_Name() { }`

## `RectIntPropertyBag.YProperty` (TypeDefIndex 3924)

**方法**

- `public override string get_Name() { }`

## `RectIntPropertyBag.WidthProperty` (TypeDefIndex 3925)

**方法**

- `public override string get_Name() { }`

## `RectIntPropertyBag.HeightProperty` (TypeDefIndex 3926)

**方法**

- `public override string get_Name() { }`

## `RectIntPropertyBag` (TypeDefIndex 3927)

## `BoundsPropertyBag.CenterProperty` (TypeDefIndex 3928)

**方法**

- `public override string get_Name() { }`

## `BoundsPropertyBag.ExtentsProperty` (TypeDefIndex 3929)

**方法**

- `public override string get_Name() { }`

## `BoundsPropertyBag` (TypeDefIndex 3930)

## `BoundsIntPropertyBag.PositionProperty` (TypeDefIndex 3931)

**方法**

- `public override string get_Name() { }`

## `BoundsIntPropertyBag.SizeProperty` (TypeDefIndex 3932)

**方法**

- `public override string get_Name() { }`

## `BoundsIntPropertyBag` (TypeDefIndex 3933)

## `SystemVersionPropertyBag.MajorProperty` (TypeDefIndex 3934)

**方法**

- `public override string get_Name() { }`

## `SystemVersionPropertyBag.MinorProperty` (TypeDefIndex 3935)

**方法**

- `public override string get_Name() { }`

## `SystemVersionPropertyBag.BuildProperty` (TypeDefIndex 3936)

**方法**

- `public override string get_Name() { }`

## `SystemVersionPropertyBag.RevisionProperty` (TypeDefIndex 3937)

**方法**

- `public override string get_Name() { }`

## `SystemVersionPropertyBag` (TypeDefIndex 3938)

## `IPropertyBagRegister` (TypeDefIndex 3939)

## `PropertyBagStore.TypedStore` (TypeDefIndex 3940)

**字段**

- `public static IPropertyBag<TContainer> PropertyBag; // 0x0`
- `private static readonly ConcurrentDictionary<Type, IPropertyBag> s_PropertyBags; // 0x0`
- `private static readonly List<Type> s_RegisteredTypes; // 0x8`
- `private static Action<Type, IPropertyBag> NewTypeRegistered; // 0x10`
- `private static ReflectedPropertyBagProvider s_PropertyBagProvider; // 0x18`

**方法**

- `internal static IPropertyBag GetPropertyBag(Type type) { }`

## `ReflectedPropertyBagAttribute` (TypeDefIndex 3942)

## `ReflectedPropertyBag` (TypeDefIndex 3943)

## `ReflectedPropertyBagProvider.` (TypeDefIndex 3944)

## `ReflectedPropertyBagProvider.` (TypeDefIndex 3945)

**字段**

- `private Type type; // 0x28`

**方法**

- `private bool MoveNext() { }`

## `ReflectedPropertyBagProvider` (TypeDefIndex 3946)

**字段**

- `private readonly MethodInfo m_CreatePropertyMethod; // 0x10`
- `private readonly MethodInfo m_CreatePropertyBagMethod; // 0x18`
- `private readonly MethodInfo m_CreateIndexedCollectionPropertyBagMethod; // 0x20`
- `private readonly MethodInfo m_CreateSetPropertyBagMethod; // 0x28`
- `private readonly MethodInfo m_CreateKeyValueCollectionPropertyBagMethod; // 0x30`
- `private readonly MethodInfo m_CreateKeyValuePairPropertyBagMethod; // 0x38`
- `private readonly MethodInfo m_CreateArrayPropertyBagMethod; // 0x40`
- `private readonly MethodInfo m_CreateListPropertyBagMethod; // 0x48`
- `private readonly MethodInfo m_CreateHashSetPropertyBagMethod; // 0x50`
- `private readonly MethodInfo m_CreateDictionaryPropertyBagMethod; // 0x58`

**方法**

- `public IPropertyBag CreatePropertyBag(Type type) { }`
- `private static IEnumerable<MemberInfo> GetPropertyMembers(Type type) { }`
- `private static bool IsValidMember(MemberInfo memberInfo) { }`
- `private static bool IsValidPropertyType(Type type) { }`
- `public static string SanitizeMemberName(MemberInfo info) { }`
- `internal static Exception ArgumentNull(string s) { }`
- `internal static Exception ArgumentOutOfRange(string s) { }`
- `internal static Exception MoreThanOneMatch() { }`
- `internal static Exception NoElements() { }`
- `internal static Exception NoMatch() { }`

## `Enumerable.Iterator` (TypeDefIndex 3950)

**字段**

- `private int threadId; // 0x0`
- `internal int state; // 0x0`
- `internal TSource current; // 0x0`

**方法**

- `public TSource get_Current() { }`
- `public virtual void Dispose() { }`
- `public IEnumerator<TSource> GetEnumerator() { }`

## `Enumerable.WhereEnumerableIterator` (TypeDefIndex 3951)

**字段**

- `private IEnumerable<TSource> source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private IEnumerator<TSource> enumerator; // 0x0`

**方法**

- `public override Enumerable.Iterator<TSource> Clone() { }`
- `public override void Dispose() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TSource> Where(Func<TSource, bool> predicate) { }`

## `Enumerable.WhereArrayIterator` (TypeDefIndex 3952)

**字段**

- `private TSource[] source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private int index; // 0x0`

**方法**

- `public override Enumerable.Iterator<TSource> Clone() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TSource> Where(Func<TSource, bool> predicate) { }`

## `Enumerable.WhereListIterator` (TypeDefIndex 3953)

**字段**

- `private List<TSource> source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private List.Enumerator<TSource> enumerator; // 0x0`

**方法**

- `public override Enumerable.Iterator<TSource> Clone() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TSource> Where(Func<TSource, bool> predicate) { }`

## `Enumerable.WhereSelectEnumerableIterator` (TypeDefIndex 3954)

**字段**

- `private IEnumerable<TSource> source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private Func<TSource, TResult> selector; // 0x0`
- `private IEnumerator<TSource> enumerator; // 0x0`

**方法**

- `public override Enumerable.Iterator<TResult> Clone() { }`
- `public override void Dispose() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TResult> Where(Func<TResult, bool> predicate) { }`

## `Enumerable.WhereSelectArrayIterator` (TypeDefIndex 3955)

**字段**

- `private TSource[] source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private Func<TSource, TResult> selector; // 0x0`
- `private int index; // 0x0`

**方法**

- `public override Enumerable.Iterator<TResult> Clone() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TResult> Where(Func<TResult, bool> predicate) { }`

## `Enumerable.WhereSelectListIterator` (TypeDefIndex 3956)

**字段**

- `private List<TSource> source; // 0x0`
- `private Func<TSource, bool> predicate; // 0x0`
- `private Func<TSource, TResult> selector; // 0x0`
- `private List.Enumerator<TSource> enumerator; // 0x0`

**方法**

- `public override Enumerable.Iterator<TResult> Clone() { }`
- `public override bool MoveNext() { }`
- `public override IEnumerable<TResult> Where(Func<TResult, bool> predicate) { }`

## `Enumerable.` (TypeDefIndex 3957)

**字段**

- `public Func<TSource, bool> predicate1; // 0x0`
- `public Func<TSource, bool> predicate2; // 0x0`

## `Enumerable.` (TypeDefIndex 3958)

**字段**

- `public Func<TMiddle, TResult> selector2; // 0x0`
- `public Func<TSource, TMiddle> selector1; // 0x0`

## `Enumerable.` (TypeDefIndex 3959)

**字段**

- `private IEqualityComparer<TSource> comparer; // 0x0`
- `private IEnumerable<TSource> source; // 0x0`

**方法**

- `private bool MoveNext() { }`

## `Enumerable.` (TypeDefIndex 3960)

**字段**

- `private int start; // 0x1C`
- `private int count; // 0x24`

**方法**

- `private bool MoveNext() { }`
- `public static IEnumerable<int> Range(int start, int count) { }`
- `private static IEnumerable<int> RangeIterator(int start, int count) { }`
- `public static int Min(IEnumerable<int> source) { }`
- `public static int Max(IEnumerable<int> source) { }`

## `EmptyEnumerable` (TypeDefIndex 3962)

**字段**

- `public static readonly TElement[] Instance; // 0x0`

## `IOrderedEnumerable` (TypeDefIndex 3963)

## `Set.Slot` (TypeDefIndex 3964)

**字段**

- `internal int hashCode; // 0x0`
- `internal TElement value; // 0x0`
- `internal int next; // 0x0`

## `Set` (TypeDefIndex 3965)

**字段**

- `private int[] buckets; // 0x0`
- `private Set.Slot<TElement>[] slots; // 0x0`
- `private int count; // 0x0`
- `private int freeList; // 0x0`
- `private IEqualityComparer<TElement> comparer; // 0x0`

**方法**

- `public bool Add(TElement value) { }`
- `private bool Find(TElement value, bool add) { }`
- `private void Resize() { }`
- `internal int InternalGetHashCode(TElement value) { }`

## `OrderedEnumerable.` (TypeDefIndex 3966)

**方法**

- `private bool MoveNext() { }`

## `OrderedEnumerable` (TypeDefIndex 3967)

**字段**

- `internal IEnumerable<TElement> source; // 0x0`

**方法**

- `public IEnumerator<TElement> GetEnumerator() { }`

## `OrderedEnumerable` (TypeDefIndex 3968)

**字段**

- `internal OrderedEnumerable<TElement> parent; // 0x0`
- `internal Func<TElement, TKey> keySelector; // 0x0`
- `internal IComparer<TKey> comparer; // 0x0`
- `internal bool descending; // 0x0`

**方法**

- `internal override EnumerableSorter<TElement> GetEnumerableSorter(EnumerableSorter<TElement> next) { }`

## `EnumerableSorter` (TypeDefIndex 3969)

**方法**

- `internal int[] Sort(TElement[] elements, int count) { }`
- `private void QuickSort(int[] map, int left, int right) { }`

## `EnumerableSorter` (TypeDefIndex 3970)

**字段**

- `internal Func<TElement, TKey> keySelector; // 0x0`
- `internal IComparer<TKey> comparer; // 0x0`
- `internal bool descending; // 0x0`
- `internal EnumerableSorter<TElement> next; // 0x0`
- `internal TKey[] keys; // 0x0`

**方法**

- `internal override void ComputeKeys(TElement[] elements, int count) { }`
- `internal override int CompareKeys(int index1, int index2) { }`

## `Buffer` (TypeDefIndex 3971)

**字段**

- `internal TElement[] items; // 0x0`
- `internal int count; // 0x0`

**方法**

- `internal TElement[] ToArray() { }`

## `HashSet.Slot` (TypeDefIndex 3972)

**字段**

- `internal int hashCode; // 0x0`
- `internal int next; // 0x0`
- `internal T value; // 0x0`

## `HashSet.Enumerator` (TypeDefIndex 3973)

**字段**

- `private HashSet<T> _set; // 0x0`
- `private int _index; // 0x0`
- `private int _version; // 0x0`
- `private T _current; // 0x0`

**方法**

- `public void Dispose() { }`
- `public bool MoveNext() { }`
- `public T get_Current() { }`

## `HashSet` (TypeDefIndex 3974)

**字段**

- `private int[] _buckets; // 0x0`
- `private HashSet.Slot<T>[] _slots; // 0x0`
- `private int _count; // 0x0`
- `private int _lastIndex; // 0x0`
- `private int _freeList; // 0x0`
- `private IEqualityComparer<T> _comparer; // 0x0`
- `private int _version; // 0x0`
- `private SerializationInfo _siInfo; // 0x0`

**方法**

- `private void CopyFrom(HashSet<T> source) { }`
- `public void Clear() { }`
- `public bool Contains(T item) { }`
- `public void CopyTo(T[] array, int arrayIndex) { }`
- `public bool Remove(T item) { }`
- `public int get_Count() { }`
- `public HashSet.Enumerator<T> GetEnumerator() { }`
- `public virtual void GetObjectData(SerializationInfo info, StreamingContext context) { }`
- `public virtual void OnDeserialization(object sender) { }`
- `public bool Add(T item) { }`
- `public void UnionWith(IEnumerable<T> other) { }`
- `public void CopyTo(T[] array) { }`
- `public void CopyTo(T[] array, int arrayIndex, int count) { }`
- `public int RemoveWhere(Predicate<T> match) { }`
- `public IEqualityComparer<T> get_Comparer() { }`
- `public void TrimExcess() { }`
- `private int Initialize(int capacity) { }`
- `private void IncreaseCapacity() { }`
- `private void SetCapacity(int newSize) { }`
- `private bool AddIfNotPresent(T value) { }`
- `private void AddValue(int index, int hashCode, T value) { }`
- `private static bool AreEqualityComparersEqual(HashSet<T> set1, HashSet<T> set2) { }`
- `private int InternalGetHashCode(T item) { }`

## `ICollectionDebugView` (TypeDefIndex 3975)

## `FaceInfo` (TypeDefIndex 3977)

**字段**

- `private int m_FaceIndex; // 0x0`
- `private string m_FamilyName; // 0x8`
- `private string m_StyleName; // 0x10`
- `private int m_PointSize; // 0x18`
- `private float m_Scale; // 0x1C`
- `private int m_UnitsPerEM; // 0x20`
- `private float m_LineHeight; // 0x24`
- `private float m_AscentLine; // 0x28`
- `private float m_CapLine; // 0x2C`
- `private float m_MeanLine; // 0x30`
- `private float m_Baseline; // 0x34`
- `private float m_DescentLine; // 0x38`
- `private float m_SuperscriptOffset; // 0x3C`
- `private float m_SuperscriptSize; // 0x40`
- `private float m_SubscriptOffset; // 0x44`
- `private float m_SubscriptSize; // 0x48`
- `private float m_UnderlineOffset; // 0x4C`
- `private float m_UnderlineThickness; // 0x50`
- `private float m_StrikethroughOffset; // 0x54`
- `private float m_StrikethroughThickness; // 0x58`
- `private float m_TabWidth; // 0x5C`

**方法**

- `internal int get_faceIndex() { }`
- `public string get_familyName() { }`
- `public string get_styleName() { }`
- `public int get_pointSize() { }`
- `public float get_scale() { }`
- `public void set_scale(float value) { }`
- `public float get_lineHeight() { }`
- `public float get_ascentLine() { }`
- `public float get_capLine() { }`
- `public void set_capLine(float value) { }`
- `public float get_meanLine() { }`
- `public void set_meanLine(float value) { }`
- `public float get_baseline() { }`
- `public float get_descentLine() { }`
- `public float get_superscriptOffset() { }`
- `public float get_superscriptSize() { }`
- `public float get_subscriptOffset() { }`
- `public float get_subscriptSize() { }`
- `public float get_underlineOffset() { }`
- `public float get_underlineThickness() { }`
- `public float get_strikethroughOffset() { }`
- `public void set_strikethroughOffset(float value) { }`
- `public float get_tabWidth() { }`

## `GlyphClassDefinitionType` (TypeDefIndex 3978)

**字段**

- `public int value__; // 0x0`

## `GlyphRect` (TypeDefIndex 3979)

**字段**

- `private int m_X; // 0x0`
- `private int m_Y; // 0x4`
- `private int m_Width; // 0x8`
- `private int m_Height; // 0xC`
- `private static readonly GlyphRect s_ZeroGlyphRect; // 0x0`

**方法**

- `public int get_x() { }`
- `public int get_y() { }`
- `public int get_width() { }`
- `public int get_height() { }`
- `public static GlyphRect get_zero() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public bool Equals(GlyphRect other) { }`

## `GlyphMetrics` (TypeDefIndex 3980)

**字段**

- `private float m_Width; // 0x0`
- `private float m_Height; // 0x4`
- `private float m_HorizontalBearingX; // 0x8`
- `private float m_HorizontalBearingY; // 0xC`
- `private float m_HorizontalAdvance; // 0x10`

**方法**

- `public float get_width() { }`
- `public float get_height() { }`
- `public float get_horizontalBearingX() { }`
- `public float get_horizontalBearingY() { }`
- `public float get_horizontalAdvance() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public bool Equals(GlyphMetrics other) { }`

## `Glyph` (TypeDefIndex 3981)

**字段**

- `private uint m_Index; // 0x10`
- `private GlyphMetrics m_Metrics; // 0x14`
- `private GlyphRect m_GlyphRect; // 0x28`
- `private float m_Scale; // 0x38`
- `private int m_AtlasIndex; // 0x3C`
- `private GlyphClassDefinitionType m_ClassDefinitionType; // 0x40`

**方法**

- `public uint get_index() { }`
- `public GlyphMetrics get_metrics() { }`
- `public GlyphRect get_glyphRect() { }`
- `public float get_scale() { }`
- `public int get_atlasIndex() { }`
- `public void set_atlasIndex(int value) { }`

## `GlyphLoadFlags` (TypeDefIndex 3982)

**字段**

- `public int value__; // 0x0`

## `FontEngineError` (TypeDefIndex 3983)

**字段**

- `public int value__; // 0x0`

## `GlyphRenderMode` (TypeDefIndex 3984)

**字段**

- `public int value__; // 0x0`

## `GlyphPackingMode` (TypeDefIndex 3985)

**字段**

- `public int value__; // 0x0`

## `FontReference` (TypeDefIndex 3986)

**字段**

- `public string familyName; // 0x0`
- `public string styleName; // 0x8`
- `public int faceIndex; // 0x10`
- `public string filePath; // 0x18`

## `FontEngine` (TypeDefIndex 3987)

**字段**

- `private static Glyph[] s_Glyphs; // 0x0`
- `private static uint[] s_GlyphIndexes_MarshallingArray_A; // 0x8`
- `private static GlyphMarshallingStruct[] s_GlyphMarshallingStruct_IN; // 0x10`
- `private static GlyphMarshallingStruct[] s_GlyphMarshallingStruct_OUT; // 0x18`
- `private static GlyphRect[] s_FreeGlyphRects; // 0x20`
- `private static GlyphRect[] s_UsedGlyphRects; // 0x28`
- `private static GlyphPairAdjustmentRecord[] s_PairAdjustmentRecords_MarshallingArray; // 0x30`
- `private static Dictionary<uint, Glyph> s_GlyphLookupDictionary; // 0x38`

**方法**

- `public static FontEngineError LoadFontFace(string filePath, int pointSize, int faceIndex) { }`
- `private static int LoadFontFace_With_Size_And_FaceIndex_Internal(string filePath, int pointSize, int faceIndex) { }`
- `public static FontEngineError LoadFontFace(Font font, int pointSize, int faceIndex) { }`
- `private static int LoadFontFace_With_Size_and_FaceIndex_FromFont_Internal(Font font, int pointSize, int faceIndex) { }`
- `public static FontEngineError LoadFontFace(string familyName, string styleName, int pointSize) { }`
- `private static int LoadFontFace_With_Size_by_FamilyName_and_StyleName_Internal(string familyName, string styleName, int pointSize) { }`
- `internal static bool TryGetSystemFontReference(string familyName, string styleName, out FontReference fontRef) { }`
- `private static bool TryGetSystemFontReference_Internal(string familyName, string styleName, out FontReference fontRef) { }`
- `public static FaceInfo GetFaceInfo() { }`
- `private static int GetFaceInfo_Internal(ref FaceInfo faceInfo) { }`
- `internal static uint GetGlyphIndex(uint unicode) { }`
- `public static bool TryGetGlyphWithUnicodeValue(uint unicode, GlyphLoadFlags flags, out Glyph glyph) { }`
- `private static bool TryGetGlyphWithUnicodeValue_Internal(uint unicode, GlyphLoadFlags loadFlags, ref GlyphMarshallingStruct glyphStruct) { }`
- `public static bool TryGetGlyphWithIndexValue(uint glyphIndex, GlyphLoadFlags flags, out Glyph glyph) { }`
- `private static bool TryGetGlyphWithIndexValue_Internal(uint glyphIndex, GlyphLoadFlags loadFlags, ref GlyphMarshallingStruct glyphStruct) { }`
- `internal static void SetTextureUploadMode(bool shouldUploadImmediately) { }`
- `internal static bool TryAddGlyphToTexture(uint glyphIndex, int padding, GlyphPackingMode packingMode, List<GlyphRect> freeGlyphRects, List<GlyphRect> usedGlyphRects, GlyphRenderMode renderMode, Texture2D texture, out Glyph glyph) { }`
- `private static bool TryAddGlyphToTexture_Internal(uint glyphIndex, int padding, GlyphPackingMode packingMode, [Out] GlyphRect[] freeGlyphRects, ref int freeGlyphRectCount, [Out] GlyphRect[] usedGlyphRects, ref int usedGlyphRectCount, GlyphRenderMode renderMode, Texture2D texture, out GlyphMarshallingStruct glyph) { }`
- `internal static bool TryAddGlyphsToTexture(List<uint> glyphIndexes, int padding, GlyphPackingMode packingMode, List<GlyphRect> freeGlyphRects, List<GlyphRect> usedGlyphRects, GlyphRenderMode renderMode, Texture2D texture, out Glyph[] glyphs) { }`
- `private static bool TryAddGlyphsToTexture_Internal(uint[] glyphIndex, int padding, GlyphPackingMode packingMode, [Out] GlyphRect[] freeGlyphRects, ref int freeGlyphRectCount, [Out] GlyphRect[] usedGlyphRects, ref int usedGlyphRectCount, GlyphRenderMode renderMode, Texture2D texture, [Out] GlyphMarshallingStruct[] glyphs, ref int glyphCount) { }`
- `internal static GlyphPairAdjustmentRecord[] GetGlyphPairAdjustmentTable(uint[] glyphIndexes) { }`
- `internal static GlyphPairAdjustmentRecord[] GetGlyphPairAdjustmentRecords(List<uint> glyphIndexes, out int recordCount) { }`
- `private static int PopulatePairAdjustmentRecordMarshallingArray_from_KernTable(uint[] glyphIndexes, out int recordCount) { }`
- `private static int GetPairAdjustmentRecordsFromMarshallingArray([Out] GlyphPairAdjustmentRecord[] glyphPairAdjustmentRecords) { }`
- `internal static void ResetAtlasTexture(Texture2D texture) { }`

## `FontEngineUtilities` (TypeDefIndex 3988)

**方法**

- `internal static int MaxValue(int a, int b, int c) { }`

## `GlyphMarshallingStruct` (TypeDefIndex 3989)

**字段**

- `public uint index; // 0x0`
- `public GlyphMetrics metrics; // 0x4`
- `public GlyphRect glyphRect; // 0x18`
- `public float scale; // 0x28`
- `public int atlasIndex; // 0x2C`
- `public GlyphClassDefinitionType classDefinitionType; // 0x30`

## `FontFeatureLookupFlags` (TypeDefIndex 3990)

**字段**

- `public int value__; // 0x0`

## `GlyphValueRecord` (TypeDefIndex 3991)

**字段**

- `private float m_XPlacement; // 0x0`
- `private float m_YPlacement; // 0x4`
- `private float m_XAdvance; // 0x8`
- `private float m_YAdvance; // 0xC`

**方法**

- `public float get_xPlacement() { }`
- `public void set_xPlacement(float value) { }`
- `public float get_yPlacement() { }`
- `public void set_yPlacement(float value) { }`
- `public float get_xAdvance() { }`
- `public float get_yAdvance() { }`
- `public static GlyphValueRecord op_Addition(GlyphValueRecord a, GlyphValueRecord b) { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public bool Equals(GlyphValueRecord other) { }`

## `GlyphAdjustmentRecord` (TypeDefIndex 3992)

**字段**

- `private uint m_GlyphIndex; // 0x0`
- `private GlyphValueRecord m_GlyphValueRecord; // 0x4`

**方法**

- `public uint get_glyphIndex() { }`
- `public GlyphValueRecord get_glyphValueRecord() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public bool Equals(GlyphAdjustmentRecord other) { }`

## `GlyphPairAdjustmentRecord` (TypeDefIndex 3993)

**字段**

- `private GlyphAdjustmentRecord m_FirstAdjustmentRecord; // 0x0`
- `private GlyphAdjustmentRecord m_SecondAdjustmentRecord; // 0x14`
- `private FontFeatureLookupFlags m_FeatureLookupFlags; // 0x28`

**方法**

- `public GlyphAdjustmentRecord get_firstAdjustmentRecord() { }`
- `public GlyphAdjustmentRecord get_secondAdjustmentRecord() { }`
- `public FontFeatureLookupFlags get_featureLookupFlags() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object obj) { }`
- `public bool Equals(GlyphPairAdjustmentRecord other) { }`

## `GlyphAnchorPoint` (TypeDefIndex 3994)

**字段**

- `private float m_XCoordinate; // 0x0`
- `private float m_YCoordinate; // 0x4`

**方法**

- `public float get_xCoordinate() { }`
- `public float get_yCoordinate() { }`

## `MarkPositionAdjustment` (TypeDefIndex 3995)

**字段**

- `private float m_XPositionAdjustment; // 0x0`
- `private float m_YPositionAdjustment; // 0x4`

**方法**

- `public float get_xPositionAdjustment() { }`
- `public float get_yPositionAdjustment() { }`

## `MarkToBaseAdjustmentRecord` (TypeDefIndex 3996)

**字段**

- `private uint m_BaseGlyphID; // 0x0`
- `private GlyphAnchorPoint m_BaseGlyphAnchorPoint; // 0x4`
- `private uint m_MarkGlyphID; // 0xC`
- `private MarkPositionAdjustment m_MarkPositionAdjustment; // 0x10`

**方法**

- `public uint get_baseGlyphID() { }`
- `public GlyphAnchorPoint get_baseGlyphAnchorPoint() { }`
- `public uint get_markGlyphID() { }`
- `public MarkPositionAdjustment get_markPositionAdjustment() { }`

## `MarkToMarkAdjustmentRecord` (TypeDefIndex 3997)

**字段**

- `private uint m_BaseMarkGlyphID; // 0x0`
- `private GlyphAnchorPoint m_BaseMarkGlyphAnchorPoint; // 0x4`
- `private uint m_CombiningMarkGlyphID; // 0xC`
- `private MarkPositionAdjustment m_CombiningMarkPositionAdjustment; // 0x10`

**方法**

- `public uint get_baseMarkGlyphID() { }`
- `public GlyphAnchorPoint get_baseMarkGlyphAnchorPoint() { }`
- `public uint get_combiningMarkGlyphID() { }`
- `public MarkPositionAdjustment get_combiningMarkPositionAdjustment() { }`

## `MultipleSubstitutionRecord` (TypeDefIndex 3998)

**字段**

- `private uint m_TargetGlyphID; // 0x0`
- `private uint[] m_SubstituteGlyphIDs; // 0x8`

## `LigatureSubstitutionRecord` (TypeDefIndex 3999)

**字段**

- `private uint[] m_ComponentGlyphIDs; // 0x0`
- `private uint m_LigatureGlyphID; // 0x8`

**方法**

- `public uint[] get_componentGlyphIDs() { }`
- `public uint get_ligatureGlyphID() { }`

## `SharedBetweenAnimatorsAttribute` (TypeDefIndex 4001)

## `StateMachineBehaviour` (TypeDefIndex 4002)

**方法**

- `public virtual void OnStateEnter(Animator animator, AnimatorStateInfo stateInfo, int layerIndex) { }`
- `public virtual void OnStateUpdate(Animator animator, AnimatorStateInfo stateInfo, int layerIndex) { }`
- `public virtual void OnStateExit(Animator animator, AnimatorStateInfo stateInfo, int layerIndex) { }`
- `public virtual void OnStateMove(Animator animator, AnimatorStateInfo stateInfo, int layerIndex) { }`
- `public virtual void OnStateIK(Animator animator, AnimatorStateInfo stateInfo, int layerIndex) { }`
- `public virtual void OnStateMachineEnter(Animator animator, int stateMachinePathHash) { }`
- `public virtual void OnStateMachineExit(Animator animator, int stateMachinePathHash) { }`
- `public virtual void OnStateEnter(Animator animator, AnimatorStateInfo stateInfo, int layerIndex, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateUpdate(Animator animator, AnimatorStateInfo stateInfo, int layerIndex, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateExit(Animator animator, AnimatorStateInfo stateInfo, int layerIndex, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateMove(Animator animator, AnimatorStateInfo stateInfo, int layerIndex, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateIK(Animator animator, AnimatorStateInfo stateInfo, int layerIndex, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateMachineEnter(Animator animator, int stateMachinePathHash, AnimatorControllerPlayable controller) { }`
- `public virtual void OnStateMachineExit(Animator animator, int stateMachinePathHash, AnimatorControllerPlayable controller) { }`

## `AnimationEventSource` (TypeDefIndex 4003)

**字段**

- `public int value__; // 0x0`

## `AnimationState` (TypeDefIndex 4004)

## `AnimationEvent` (TypeDefIndex 4005)

**字段**

- `internal float m_Time; // 0x10`
- `internal string m_FunctionName; // 0x18`
- `internal string m_StringParameter; // 0x20`
- `internal Object m_ObjectReferenceParameter; // 0x28`
- `internal float m_FloatParameter; // 0x30`
- `internal int m_IntParameter; // 0x34`
- `internal int m_MessageOptions; // 0x38`
- `internal AnimationEventSource m_Source; // 0x3C`
- `internal AnimationState m_StateSender; // 0x40`
- `internal AnimatorStateInfo m_AnimatorStateInfo; // 0x48`
- `internal AnimatorClipInfo m_AnimatorClipInfo; // 0x6C`

## `AnimationClip` (TypeDefIndex 4006)

**方法**

- `private static void Internal_CreateAnimationClip(AnimationClip self) { }`
- `public float get_length() { }`

## `StateInfoIndex` (TypeDefIndex 4007)

**字段**

- `public int value__; // 0x0`

## `AnimatorClipInfo` (TypeDefIndex 4008)

**字段**

- `private int m_ClipInstanceID; // 0x0`
- `private float m_Weight; // 0x4`

**方法**

- `public AnimationClip get_clip() { }`
- `public float get_weight() { }`
- `private static AnimationClip InstanceIDToAnimationClipPPtr(int instanceID) { }`

## `AnimatorStateInfo` (TypeDefIndex 4009)

**字段**

- `private int m_Name; // 0x0`
- `private int m_Path; // 0x4`
- `private int m_FullPath; // 0x8`
- `private float m_NormalizedTime; // 0xC`
- `private float m_Length; // 0x10`
- `private float m_Speed; // 0x14`
- `private float m_SpeedMultiplier; // 0x18`
- `private int m_Tag; // 0x1C`
- `private int m_Loop; // 0x20`

**方法**

- `public int get_fullPathHash() { }`
- `public float get_normalizedTime() { }`
- `public float get_speed() { }`
- `public float get_speedMultiplier() { }`

## `AnimatorTransitionInfo` (TypeDefIndex 4010)

**字段**

- `private int m_FullPath; // 0x0`
- `private int m_UserName; // 0x4`
- `private int m_Name; // 0x8`
- `private bool m_HasFixedDuration; // 0xC`
- `private float m_Duration; // 0x10`
- `private float m_NormalizedTime; // 0x14`
- `private bool m_AnyState; // 0x18`
- `private int m_TransitionType; // 0x1C`

## `Animator` (TypeDefIndex 4011)

**方法**

- `public void SetTrigger(string name) { }`
- `public void ResetTrigger(string name) { }`
- `public int get_layerCount() { }`
- `public string GetLayerName(int layerIndex) { }`
- `public float GetLayerWeight(int layerIndex) { }`
- `private void GetAnimatorStateInfo(int layerIndex, StateInfoIndex stateInfoIndex, out AnimatorStateInfo info) { }`
- `public AnimatorStateInfo GetCurrentAnimatorStateInfo(int layerIndex) { }`
- `public AnimatorStateInfo GetNextAnimatorStateInfo(int layerIndex) { }`
- `internal int GetAnimatorClipInfoCount(int layerIndex, bool current) { }`
- `public int GetCurrentAnimatorClipInfoCount(int layerIndex) { }`
- `public int GetNextAnimatorClipInfoCount(int layerIndex) { }`
- `public void GetCurrentAnimatorClipInfo(int layerIndex, List<AnimatorClipInfo> clips) { }`
- `private void GetAnimatorClipInfoInternal(int layerIndex, bool isCurrent, object clips) { }`
- `public void GetNextAnimatorClipInfo(int layerIndex, List<AnimatorClipInfo> clips) { }`
- `public bool get_hasBoundPlayables() { }`
- `private void SetTriggerString(string name) { }`
- `private void ResetTriggerString(string name) { }`

## `AnimatorOverrideController.OnOverrideControllerDirtyCallback` (TypeDefIndex 4012)

**方法**

- `public virtual void Invoke() { }`

## `AnimatorOverrideController` (TypeDefIndex 4013)

**字段**

- `internal AnimatorOverrideController.OnOverrideControllerDirtyCallback OnOverrideControllerDirty; // 0x18`

**方法**

- `internal static void OnInvalidateOverrideController(AnimatorOverrideController controller) { }`

## `SkeletonBone` (TypeDefIndex 4014)

**字段**

- `public string name; // 0x0`
- `internal string parentName; // 0x8`
- `public Vector3 position; // 0x10`
- `public Quaternion rotation; // 0x1C`
- `public Vector3 scale; // 0x2C`

## `HumanLimit` (TypeDefIndex 4015)

**字段**

- `private Vector3 m_Min; // 0x0`
- `private Vector3 m_Max; // 0xC`
- `private Vector3 m_Center; // 0x18`
- `private float m_AxisLength; // 0x24`
- `private int m_UseDefaultValues; // 0x28`

## `HumanBone` (TypeDefIndex 4016)

**字段**

- `private string m_BoneName; // 0x0`
- `private string m_HumanName; // 0x8`
- `public HumanLimit limit; // 0x10`

## `Motion` (TypeDefIndex 4017)

**方法**

- `public bool get_isLooping() { }`

## `RuntimeAnimatorController` (TypeDefIndex 4018)

## `DiscreteEvaluationAttribute` (TypeDefIndex 4019)

## `NotKeyableAttribute` (TypeDefIndex 4020)

## `AnimationClipPlayable` (TypeDefIndex 4021)

**字段**

- `private PlayableHandle m_Handle; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationClipPlayable other) { }`

## `AnimationHumanStream` (TypeDefIndex 4022)

**字段**

- `private IntPtr stream; // 0x0`

## `AnimationLayerMixerPlayable` (TypeDefIndex 4023)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationLayerMixerPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationLayerMixerPlayable other) { }`
- `private static void SetSingleLayerOptimizationInternal(ref PlayableHandle handle, bool value) { }`

## `AnimationMixerPlayable` (TypeDefIndex 4024)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationMixerPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationMixerPlayable other) { }`

## `AnimationMotionXToDeltaPlayable` (TypeDefIndex 4025)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationMotionXToDeltaPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationMotionXToDeltaPlayable other) { }`

## `AnimationOffsetPlayable` (TypeDefIndex 4026)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationOffsetPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationOffsetPlayable other) { }`

## `AnimationPlayableOutput` (TypeDefIndex 4027)

**字段**

- `private PlayableOutputHandle m_Handle; // 0x0`

## `AnimationPosePlayable` (TypeDefIndex 4028)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationPosePlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationPosePlayable other) { }`

## `AnimationRemoveScalePlayable` (TypeDefIndex 4029)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationRemoveScalePlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationRemoveScalePlayable other) { }`

## `AnimationScriptPlayable` (TypeDefIndex 4030)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimationScriptPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AnimationScriptPlayable other) { }`

## `AnimationStream` (TypeDefIndex 4031)

**字段**

- `private uint m_AnimatorBindingsVersion; // 0x0`
- `private IntPtr constant; // 0x8`
- `private IntPtr input; // 0x10`
- `private IntPtr output; // 0x18`
- `private IntPtr workspace; // 0x20`
- `private IntPtr inputStreamAccessor; // 0x28`
- `private IntPtr animationHandleBinder; // 0x30`

## `AnimatorControllerPlayable` (TypeDefIndex 4032)

**字段**

- `private PlayableHandle m_Handle; // 0x0`
- `private static readonly AnimatorControllerPlayable m_NullPlayable; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public void SetHandle(PlayableHandle handle) { }`
- `public bool Equals(AnimatorControllerPlayable other) { }`

## `ControllerColliderHit` (TypeDefIndex 4034)

**字段**

- `internal CharacterController m_Controller; // 0x10`
- `internal Collider m_Collider; // 0x18`
- `internal Vector3 m_Point; // 0x20`
- `internal Vector3 m_Normal; // 0x2C`
- `internal Vector3 m_MoveDirection; // 0x38`
- `internal float m_MoveLength; // 0x44`
- `internal int m_Push; // 0x48`

## `Collision` (TypeDefIndex 4035)

**字段**

- `private ContactPairHeader m_Header; // 0x10`
- `private ContactPair m_Pair; // 0x38`
- `private bool m_Flipped; // 0x60`
- `private ContactPoint[] m_LegacyContacts; // 0x68`

**方法**

- `internal void set_Flipped(bool value) { }`
- `internal void Reuse(in ContactPairHeader header, in ContactPair pair) { }`

## `QueryTriggerInteraction` (TypeDefIndex 4036)

**字段**

- `public int value__; // 0x0`

## `Physics.ContactEventDelegate` (TypeDefIndex 4037)

**方法**

- `public virtual void Invoke(PhysicsScene scene, NativeArray.ReadOnly<ContactPairHeader> headerArray) { }`

## `Physics` (TypeDefIndex 4038)

**字段**

- `private static Action<PhysicsScene, NativeArray<ModifiableContactPair>> ContactModifyEvent; // 0x0`
- `private static Action<PhysicsScene, NativeArray<ModifiableContactPair>> ContactModifyEventCCD; // 0x8`
- `private static Physics.ContactEventDelegate ContactEvent; // 0x10`
- `private static readonly Collision s_ReusableCollision; // 0x18`

**方法**

- `private static void OnSceneContactModify(PhysicsScene scene, IntPtr buffer, int count, bool isCCD) { }`
- `public static bool get_invokeCollisionCallbacks() { }`
- `public static PhysicsScene get_defaultPhysicsScene() { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, float maxDistance, int layerMask) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, float maxDistance) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, out RaycastHit hitInfo, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, out RaycastHit hitInfo, float maxDistance, int layerMask) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, out RaycastHit hitInfo, float maxDistance) { }`
- `public static bool Raycast(Vector3 origin, Vector3 direction, out RaycastHit hitInfo) { }`
- `public static bool Raycast(Ray ray, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static bool Raycast(Ray ray, float maxDistance, int layerMask) { }`
- `public static bool Raycast(Ray ray, float maxDistance) { }`
- `public static bool Raycast(Ray ray) { }`
- `public static bool Raycast(Ray ray, out RaycastHit hitInfo, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static bool Raycast(Ray ray, out RaycastHit hitInfo, float maxDistance, int layerMask) { }`
- `public static bool Raycast(Ray ray, out RaycastHit hitInfo, float maxDistance) { }`
- `public static bool Raycast(Ray ray, out RaycastHit hitInfo) { }`
- `private static RaycastHit[] Internal_RaycastAll(PhysicsScene physicsScene, Ray ray, float maxDistance, int mask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static RaycastHit[] RaycastAll(Vector3 origin, Vector3 direction, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static RaycastHit[] RaycastAll(Vector3 origin, Vector3 direction, float maxDistance, int layerMask) { }`
- `public static RaycastHit[] RaycastAll(Vector3 origin, Vector3 direction, float maxDistance) { }`
- `public static RaycastHit[] RaycastAll(Vector3 origin, Vector3 direction) { }`
- `public static RaycastHit[] RaycastAll(Ray ray, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static RaycastHit[] RaycastAll(Ray ray, float maxDistance, int layerMask) { }`
- `public static RaycastHit[] RaycastAll(Ray ray, float maxDistance) { }`
- `public static RaycastHit[] RaycastAll(Ray ray) { }`
- `public static int RaycastNonAlloc(Ray ray, RaycastHit[] results, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static int RaycastNonAlloc(Ray ray, RaycastHit[] results, float maxDistance, int layerMask) { }`
- `public static int RaycastNonAlloc(Ray ray, RaycastHit[] results, float maxDistance) { }`
- `public static int RaycastNonAlloc(Ray ray, RaycastHit[] results) { }`
- `public static int RaycastNonAlloc(Vector3 origin, Vector3 direction, RaycastHit[] results, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public static int RaycastNonAlloc(Vector3 origin, Vector3 direction, RaycastHit[] results, float maxDistance, int layerMask) { }`
- `public static int RaycastNonAlloc(Vector3 origin, Vector3 direction, RaycastHit[] results, float maxDistance) { }`
- `public static int RaycastNonAlloc(Vector3 origin, Vector3 direction, RaycastHit[] results) { }`
- `public static bool get_reuseCollisionCallbacks() { }`
- `internal static Collider GetColliderByInstanceID(int instanceID) { }`
- `internal static Component GetBodyByInstanceID(int instanceID) { }`
- `private static void SendOnCollisionEnter(Component component, Collision collision) { }`
- `private static void SendOnCollisionStay(Component component, Collision collision) { }`
- `private static void SendOnCollisionExit(Component component, Collision collision) { }`
- `private static void OnSceneContact(PhysicsScene scene, IntPtr buffer, int count) { }`
- `private static void ReportContacts(NativeArray.ReadOnly<ContactPairHeader> array) { }`
- `private static Collision GetCollisionToReport(in ContactPairHeader header, in ContactPair pair, bool flipped) { }`
- `private static void get_defaultPhysicsScene_Injected(out PhysicsScene ret) { }`
- `private static RaycastHit[] Internal_RaycastAll_Injected(ref PhysicsScene physicsScene, ref Ray ray, float maxDistance, int mask, QueryTriggerInteraction queryTriggerInteraction) { }`

## `ModifiableContactPair` (TypeDefIndex 4039)

**字段**

- `private IntPtr actor; // 0x0`
- `private IntPtr otherActor; // 0x8`
- `private IntPtr shape; // 0x10`
- `private IntPtr otherShape; // 0x18`
- `public Quaternion rotation; // 0x20`
- `public Vector3 position; // 0x30`
- `public Quaternion otherRotation; // 0x3C`
- `public Vector3 otherPosition; // 0x4C`
- `private int numContacts; // 0x58`
- `private IntPtr contacts; // 0x60`

## `RaycastHit` (TypeDefIndex 4040)

**字段**

- `internal Vector3 m_Point; // 0x0`
- `internal Vector3 m_Normal; // 0xC`
- `internal uint m_FaceID; // 0x18`
- `internal float m_Distance; // 0x1C`
- `internal Vector2 m_UV; // 0x20`
- `internal int m_Collider; // 0x28`

**方法**

- `public Collider get_collider() { }`
- `public Vector3 get_point() { }`
- `public Vector3 get_normal() { }`
- `public float get_distance() { }`

## `Rigidbody` (TypeDefIndex 4041)

**方法**

- `public void set_position(Vector3 value) { }`
- `public void set_rotation(Quaternion value) { }`
- `public void MovePosition(Vector3 position) { }`
- `private void set_position_Injected(ref Vector3 value) { }`
- `private void set_rotation_Injected(ref Quaternion value) { }`
- `private void MovePosition_Injected(ref Vector3 position) { }`

## `Collider` (TypeDefIndex 4042)

## `CharacterController` (TypeDefIndex 4043)

## `MeshCollider` (TypeDefIndex 4044)

## `CapsuleCollider` (TypeDefIndex 4045)

## `BoxCollider` (TypeDefIndex 4046)

## `SphereCollider` (TypeDefIndex 4047)

## `ContactPoint` (TypeDefIndex 4048)

**字段**

- `internal Vector3 m_Point; // 0x0`
- `internal Vector3 m_Normal; // 0xC`
- `internal Vector3 m_Impulse; // 0x18`
- `internal int m_ThisColliderInstanceID; // 0x24`
- `internal int m_OtherColliderInstanceID; // 0x28`
- `internal float m_Separation; // 0x2C`

## `PhysicsScene` (TypeDefIndex 4049)

**字段**

- `private int m_Handle; // 0x0`

**方法**

- `public override string ToString() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object other) { }`
- `public bool Equals(PhysicsScene other) { }`
- `public bool Raycast(Vector3 origin, Vector3 direction, float maxDistance = ∞, int layerMask = -5, QueryTriggerInteraction queryTriggerInteraction = 0) { }`
- `private static bool Internal_RaycastTest(PhysicsScene physicsScene, Ray ray, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public bool Raycast(Vector3 origin, Vector3 direction, out RaycastHit hitInfo, float maxDistance = ∞, int layerMask = -5, QueryTriggerInteraction queryTriggerInteraction = 0) { }`
- `private static bool Internal_Raycast(PhysicsScene physicsScene, Ray ray, float maxDistance, ref RaycastHit hit, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `public int Raycast(Vector3 origin, Vector3 direction, RaycastHit[] raycastHits, float maxDistance = ∞, int layerMask = -5, QueryTriggerInteraction queryTriggerInteraction = 0) { }`
- `private static int Internal_RaycastNonAlloc(PhysicsScene physicsScene, Ray ray, RaycastHit[] raycastHits, float maxDistance, int mask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `private static bool Internal_RaycastTest_Injected(ref PhysicsScene physicsScene, ref Ray ray, float maxDistance, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `private static bool Internal_Raycast_Injected(ref PhysicsScene physicsScene, ref Ray ray, float maxDistance, ref RaycastHit hit, int layerMask, QueryTriggerInteraction queryTriggerInteraction) { }`
- `private static int Internal_RaycastNonAlloc_Injected(ref PhysicsScene physicsScene, ref Ray ray, RaycastHit[] raycastHits, float maxDistance, int mask, QueryTriggerInteraction queryTriggerInteraction) { }`

## `ContactPairHeader` (TypeDefIndex 4050)

**字段**

- `internal readonly int m_BodyID; // 0x0`
- `internal readonly int m_OtherBodyID; // 0x4`
- `internal readonly IntPtr m_StartPtr; // 0x8`
- `internal readonly uint m_NbPairs; // 0x10`
- `internal readonly CollisionPairHeaderFlags m_Flags; // 0x14`
- `internal readonly Vector3 m_RelativeVelocity; // 0x18`

**方法**

- `public Component get_Body() { }`
- `public Component get_OtherBody() { }`
- `internal bool get_HasRemovedBody() { }`

## `ContactPair` (TypeDefIndex 4051)

**字段**

- `internal readonly int m_ColliderID; // 0x0`
- `internal readonly int m_OtherColliderID; // 0x4`
- `internal readonly IntPtr m_StartPtr; // 0x8`
- `internal readonly uint m_NbPoints; // 0x10`
- `internal readonly CollisionPairFlags m_Flags; // 0x14`
- `internal readonly CollisionPairEventFlags m_Events; // 0x16`
- `internal readonly Vector3 m_ImpulseSum; // 0x18`

**方法**

- `public Collider get_Collider() { }`
- `public Collider get_OtherCollider() { }`
- `public bool get_IsCollisionEnter() { }`
- `public bool get_IsCollisionExit() { }`
- `public bool get_IsCollisionStay() { }`
- `internal bool get_HasRemovedCollider() { }`
- `internal int ExtractContactsArray(ContactPoint[] managedContainer, bool flipped) { }`
- `private static int ExtractContactsArray_Injected(ref ContactPair _unity_self, ContactPoint[] managedContainer, bool flipped) { }`

## `CollisionPairHeaderFlags` (TypeDefIndex 4052)

**字段**

- `public ushort value__; // 0x0`

## `CollisionPairFlags` (TypeDefIndex 4053)

**字段**

- `public ushort value__; // 0x0`

## `CollisionPairEventFlags` (TypeDefIndex 4054)

**字段**

- `public ushort value__; // 0x0`

## `ICanvasRaycastFilter` (TypeDefIndex 4056)

## `CanvasGroup` (TypeDefIndex 4057)

**方法**

- `public float get_alpha() { }`
- `public void set_alpha(float value) { }`
- `public bool get_interactable() { }`
- `public bool get_blocksRaycasts() { }`
- `public void set_blocksRaycasts(bool value) { }`
- `public bool get_ignoreParentGroups() { }`
- `public void set_ignoreParentGroups(bool value) { }`
- `public bool IsRaycastLocationValid(Vector2 sp, Camera eventCamera) { }`

## `CanvasRenderer` (TypeDefIndex 4058)

**方法**

- `public void set_hasPopInstruction(bool value) { }`
- `public int get_materialCount() { }`
- `public void set_materialCount(int value) { }`
- `public void set_popMaterialCount(int value) { }`
- `public int get_absoluteDepth() { }`
- `public bool get_hasMoved() { }`
- `public bool get_cull() { }`
- `public void set_cull(bool value) { }`
- `public void SetColor(Color color) { }`
- `public Color GetColor() { }`
- `public void EnableRectClipping(Rect rect) { }`
- `public void set_clippingSoftness(Vector2 value) { }`
- `public void DisableRectClipping() { }`
- `public void SetMaterial(Material material, int index) { }`
- `public void SetPopMaterial(Material material, int index) { }`
- `public void SetTexture(Texture texture) { }`
- `public void SetAlphaTexture(Texture texture) { }`
- `public void SetMesh(Mesh mesh) { }`
- `public void Clear() { }`
- `public void SetMaterial(Material material, Texture texture) { }`
- `public static void SplitUIVertexStreams(List<UIVertex> verts, List<Vector3> positions, List<Color32> colors, List<Vector4> uv0S, List<Vector4> uv1S, List<Vector4> uv2S, List<Vector4> uv3S, List<Vector3> normals, List<Vector4> tangents, List<int> indices) { }`
- `public static void CreateUIVertexStream(List<UIVertex> verts, List<Vector3> positions, List<Color32> colors, List<Vector4> uv0S, List<Vector4> uv1S, List<Vector4> uv2S, List<Vector4> uv3S, List<Vector3> normals, List<Vector4> tangents, List<int> indices) { }`
- `public static void AddUIVertexStream(List<UIVertex> verts, List<Vector3> positions, List<Color32> colors, List<Vector4> uv0S, List<Vector4> uv1S, List<Vector4> uv2S, List<Vector4> uv3S, List<Vector3> normals, List<Vector4> tangents) { }`
- `private static void SplitIndicesStreamsInternal(object verts, object indices) { }`
- `private static void SplitUIVertexStreamsInternal(object verts, object positions, object colors, object uv0S, object uv1S, object uv2S, object uv3S, object normals, object tangents) { }`
- `private static void CreateUIVertexStreamInternal(object verts, object positions, object colors, object uv0S, object uv1S, object uv2S, object uv3S, object normals, object tangents, object indices) { }`
- `private void SetColor_Injected(ref Color color) { }`
- `private void GetColor_Injected(out Color ret) { }`
- `private void EnableRectClipping_Injected(ref Rect rect) { }`
- `private void set_clippingSoftness_Injected(ref Vector2 value) { }`

## `RectTransformUtility` (TypeDefIndex 4059)

**字段**

- `private static readonly Vector3[] s_Corners; // 0x0`

**方法**

- `public static Vector2 PixelAdjustPoint(Vector2 point, Transform elementTransform, Canvas canvas) { }`
- `public static Rect PixelAdjustRect(RectTransform rectTransform, Canvas canvas) { }`
- `private static bool PointInRectangle(Vector2 screenPoint, RectTransform rect, Camera cam, Vector4 offset) { }`
- `public static bool RectangleContainsScreenPoint(RectTransform rect, Vector2 screenPoint, Camera cam) { }`
- `public static bool RectangleContainsScreenPoint(RectTransform rect, Vector2 screenPoint, Camera cam, Vector4 offset) { }`
- `public static bool ScreenPointToWorldPointInRectangle(RectTransform rect, Vector2 screenPoint, Camera cam, out Vector3 worldPoint) { }`
- `public static bool ScreenPointToLocalPointInRectangle(RectTransform rect, Vector2 screenPoint, Camera cam, out Vector2 localPoint) { }`
- `public static Ray ScreenPointToRay(Camera cam, Vector2 screenPos) { }`
- `public static Vector2 WorldToScreenPoint(Camera cam, Vector3 worldPoint) { }`
- `public static void FlipLayoutOnAxis(RectTransform rect, int axis, bool keepPositioning, bool recursive) { }`
- `public static void FlipLayoutAxes(RectTransform rect, bool keepPositioning, bool recursive) { }`
- `private static Vector2 GetTransposed(Vector2 input) { }`
- `private static void PixelAdjustPoint_Injected(ref Vector2 point, Transform elementTransform, Canvas canvas, out Vector2 ret) { }`
- `private static void PixelAdjustRect_Injected(RectTransform rectTransform, Canvas canvas, out Rect ret) { }`
- `private static bool PointInRectangle_Injected(ref Vector2 screenPoint, RectTransform rect, Camera cam, ref Vector4 offset) { }`

## `RenderMode` (TypeDefIndex 4060)

**字段**

- `public int value__; // 0x0`

## `Canvas.WillRenderCanvases` (TypeDefIndex 4061)

**方法**

- `public virtual void Invoke() { }`

## `Canvas` (TypeDefIndex 4062)

**字段**

- `private static Canvas.WillRenderCanvases preWillRenderCanvases; // 0x0`
- `private static Canvas.WillRenderCanvases willRenderCanvases; // 0x8`

**方法**

- `public static void add_preWillRenderCanvases(Canvas.WillRenderCanvases value) { }`
- `public static void remove_preWillRenderCanvases(Canvas.WillRenderCanvases value) { }`
- `public static void add_willRenderCanvases(Canvas.WillRenderCanvases value) { }`
- `public static void remove_willRenderCanvases(Canvas.WillRenderCanvases value) { }`
- `public RenderMode get_renderMode() { }`
- `public void set_renderMode(RenderMode value) { }`
- `public bool get_isRootCanvas() { }`
- `public float get_scaleFactor() { }`
- `public void set_scaleFactor(float value) { }`
- `public float get_referencePixelsPerUnit() { }`
- `public void set_referencePixelsPerUnit(float value) { }`
- `public bool get_pixelPerfect() { }`
- `public int get_renderOrder() { }`
- `public bool get_overrideSorting() { }`
- `public void set_overrideSorting(bool value) { }`
- `public int get_sortingOrder() { }`
- `public void set_sortingOrder(int value) { }`
- `public int get_targetDisplay() { }`
- `public int get_sortingLayerID() { }`
- `public void set_sortingLayerID(int value) { }`
- `public Canvas get_rootCanvas() { }`
- `public Vector2 get_renderingDisplaySize() { }`
- `internal static Action<int> get_externBeginRenderOverlays() { }`
- `internal static void set_externBeginRenderOverlays(Action<int> value) { }`
- `internal static Action<int, int> get_externRenderOverlaysBefore() { }`
- `internal static void set_externRenderOverlaysBefore(Action<int, int> value) { }`
- `internal static Action<int> get_externEndRenderOverlays() { }`
- `internal static void set_externEndRenderOverlays(Action<int> value) { }`
- `internal static void SetExternalCanvasEnabled(bool enabled) { }`
- `public Camera get_worldCamera() { }`
- `public static Material GetDefaultCanvasMaterial() { }`
- `public static Material GetETC1SupportedCanvasMaterial() { }`
- `public static void ForceUpdateCanvases() { }`
- `private static void SendPreWillRenderCanvases() { }`
- `private static void SendWillRenderCanvases() { }`
- `private static void BeginRenderExtraOverlays(int displayIndex) { }`
- `private static void RenderExtraOverlaysBefore(int displayIndex, int sortingOrder) { }`
- `private static void EndRenderExtraOverlays(int displayIndex) { }`
- `private void get_renderingDisplaySize_Injected(out Vector2 ret) { }`

## `UISystemProfilerApi.SampleType` (TypeDefIndex 4063)

**字段**

- `public int value__; // 0x0`

**方法**

- `public static void BeginSample(UISystemProfilerApi.SampleType type) { }`
- `public static void EndSample(UISystemProfilerApi.SampleType type) { }`
- `public static void AddMarker(string name, Object obj) { }`

## `PhysicsScene2D` (TypeDefIndex 4066)

**字段**

- `private int m_Handle; // 0x0`

**方法**

- `public override string ToString() { }`
- `public override int GetHashCode() { }`
- `public override bool Equals(object other) { }`
- `public bool Equals(PhysicsScene2D other) { }`
- `public RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance, int layerMask = -5) { }`
- `public RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter) { }`
- `private static RaycastHit2D Raycast_Internal(PhysicsScene2D physicsScene, Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter) { }`
- `public int Raycast(Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter, RaycastHit2D[] results) { }`
- `private static int RaycastArray_Internal(PhysicsScene2D physicsScene, Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter, RaycastHit2D[] results) { }`
- `public int Raycast(Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter, List<RaycastHit2D> results) { }`
- `private static int RaycastList_Internal(PhysicsScene2D physicsScene, Vector2 origin, Vector2 direction, float distance, ContactFilter2D contactFilter, List<RaycastHit2D> results) { }`
- `public int GetRayIntersection(Ray ray, float distance, RaycastHit2D[] results, int layerMask = -5) { }`
- `private static int GetRayIntersectionArray_Internal(PhysicsScene2D physicsScene, Vector3 origin, Vector3 direction, float distance, int layerMask, RaycastHit2D[] results) { }`
- `private static void Raycast_Internal_Injected(ref PhysicsScene2D physicsScene, ref Vector2 origin, ref Vector2 direction, float distance, ref ContactFilter2D contactFilter, out RaycastHit2D ret) { }`
- `private static int RaycastArray_Internal_Injected(ref PhysicsScene2D physicsScene, ref Vector2 origin, ref Vector2 direction, float distance, ref ContactFilter2D contactFilter, RaycastHit2D[] results) { }`
- `private static int RaycastList_Internal_Injected(ref PhysicsScene2D physicsScene, ref Vector2 origin, ref Vector2 direction, float distance, ref ContactFilter2D contactFilter, List<RaycastHit2D> results) { }`
- `private static int GetRayIntersectionArray_Internal_Injected(ref PhysicsScene2D physicsScene, ref Vector3 origin, ref Vector3 direction, float distance, int layerMask, RaycastHit2D[] results) { }`

## `Physics2D` (TypeDefIndex 4067)

**字段**

- `private static List<Rigidbody2D> m_LastDisabledRigidbody2D; // 0x0`

**方法**

- `public static PhysicsScene2D get_defaultPhysicsScene() { }`
- `public static bool get_queriesHitTriggers() { }`
- `public static RaycastHit2D Raycast(Vector2 origin, Vector2 direction) { }`
- `public static RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance) { }`
- `public static RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance, int layerMask) { }`
- `public static RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance, int layerMask, float minDepth) { }`
- `public static RaycastHit2D Raycast(Vector2 origin, Vector2 direction, float distance, int layerMask, float minDepth, float maxDepth) { }`
- `public static int Raycast(Vector2 origin, Vector2 direction, ContactFilter2D contactFilter, RaycastHit2D[] results) { }`
- `public static int Raycast(Vector2 origin, Vector2 direction, ContactFilter2D contactFilter, RaycastHit2D[] results, float distance) { }`
- `public static int Raycast(Vector2 origin, Vector2 direction, ContactFilter2D contactFilter, List<RaycastHit2D> results, float distance = ∞) { }`
- `public static RaycastHit2D[] GetRayIntersectionAll(Ray ray) { }`
- `public static RaycastHit2D[] GetRayIntersectionAll(Ray ray, float distance) { }`
- `public static RaycastHit2D[] GetRayIntersectionAll(Ray ray, float distance, int layerMask) { }`
- `private static RaycastHit2D[] GetRayIntersectionAll_Internal(PhysicsScene2D physicsScene, Vector3 origin, Vector3 direction, float distance, int layerMask) { }`
- `public static int GetRayIntersectionNonAlloc(Ray ray, RaycastHit2D[] results) { }`
- `public static int GetRayIntersectionNonAlloc(Ray ray, RaycastHit2D[] results, float distance) { }`
- `public static int GetRayIntersectionNonAlloc(Ray ray, RaycastHit2D[] results, float distance, int layerMask) { }`
- `private static RaycastHit2D[] GetRayIntersectionAll_Internal_Injected(ref PhysicsScene2D physicsScene, ref Vector3 origin, ref Vector3 direction, float distance, int layerMask) { }`

## `RigidbodyType2D` (TypeDefIndex 4068)

**字段**

- `public int value__; // 0x0`

## `ContactFilter2D` (TypeDefIndex 4069)

**字段**

- `public bool useTriggers; // 0x0`
- `public bool useLayerMask; // 0x1`
- `public bool useDepth; // 0x2`
- `public bool useOutsideDepth; // 0x3`
- `public bool useNormalAngle; // 0x4`
- `public bool useOutsideNormalAngle; // 0x5`
- `public LayerMask layerMask; // 0x8`
- `public float minDepth; // 0xC`
- `public float maxDepth; // 0x10`
- `public float minNormalAngle; // 0x14`
- `public float maxNormalAngle; // 0x18`

**方法**

- `private void CheckConsistency() { }`
- `public void SetLayerMask(LayerMask layerMask) { }`
- `public void SetDepth(float minDepth, float maxDepth) { }`
- `internal static ContactFilter2D CreateLegacyFilter(int layerMask, float minDepth, float maxDepth) { }`
- `private static void CheckConsistency_Injected(ref ContactFilter2D _unity_self) { }`

## `Collision2D` (TypeDefIndex 4070)

**字段**

- `internal int m_Collider; // 0x10`
- `internal int m_OtherCollider; // 0x14`
- `internal int m_Rigidbody; // 0x18`
- `internal int m_OtherRigidbody; // 0x1C`
- `internal Vector2 m_RelativeVelocity; // 0x20`
- `internal int m_Enabled; // 0x28`
- `internal int m_ContactCount; // 0x2C`
- `internal ContactPoint2D[] m_ReusedContacts; // 0x30`
- `internal ContactPoint2D[] m_LegacyContacts; // 0x38`

## `ContactPoint2D` (TypeDefIndex 4071)

**字段**

- `private Vector2 m_Point; // 0x0`
- `private Vector2 m_Normal; // 0x8`
- `private Vector2 m_RelativeVelocity; // 0x10`
- `private float m_Separation; // 0x18`
- `private float m_NormalImpulse; // 0x1C`
- `private float m_TangentImpulse; // 0x20`
- `private int m_Collider; // 0x24`
- `private int m_OtherCollider; // 0x28`
- `private int m_Rigidbody; // 0x2C`
- `private int m_OtherRigidbody; // 0x30`
- `private int m_Enabled; // 0x34`

## `RaycastHit2D` (TypeDefIndex 4072)

**字段**

- `private Vector2 m_Centroid; // 0x0`
- `private Vector2 m_Point; // 0x8`
- `private Vector2 m_Normal; // 0x10`
- `private float m_Distance; // 0x18`
- `private float m_Fraction; // 0x1C`
- `private int m_Collider; // 0x20`

**方法**

- `public Vector2 get_point() { }`
- `public Vector2 get_normal() { }`
- `public float get_distance() { }`
- `public Collider2D get_collider() { }`

## `Rigidbody2D` (TypeDefIndex 4073)

**方法**

- `public void set_position(Vector2 value) { }`
- `public void set_rotation(float value) { }`
- `public void MovePosition(Vector2 position) { }`
- `public void set_gravityScale(float value) { }`
- `public void set_bodyType(RigidbodyType2D value) { }`
- `public void set_isKinematic(bool value) { }`
- `private void set_position_Injected(ref Vector2 value) { }`
- `private void MovePosition_Injected(ref Vector2 position) { }`

## `Collider2D` (TypeDefIndex 4074)

**方法**

- `public void set_isTrigger(bool value) { }`

## `PolygonCollider2D` (TypeDefIndex 4075)

**方法**

- `public void SetPath(int index, Vector2[] points) { }`
- `private void SetPath_Internal(int index, Vector2[] points) { }`

## `Joint2D` (TypeDefIndex 4076)

**方法**

- `public Rigidbody2D get_connectedBody() { }`

## `AnchoredJoint2D` (TypeDefIndex 4077)

**方法**

- `public Vector2 get_connectedAnchor() { }`
- `private void get_connectedAnchor_Injected(out Vector2 ret) { }`

## `HingeJoint2D` (TypeDefIndex 4078)

## `FontStyle` (TypeDefIndex 4080)

**字段**

- `public int value__; // 0x0`

## `TextGenerationError` (TypeDefIndex 4081)

**字段**

- `public int value__; // 0x0`

## `TextGenerationSettings` (TypeDefIndex 4082)

**字段**

- `public Font font; // 0x0`
- `public Color color; // 0x8`
- `public int fontSize; // 0x18`
- `public float lineSpacing; // 0x1C`
- `public bool richText; // 0x20`
- `public float scaleFactor; // 0x24`
- `public FontStyle fontStyle; // 0x28`
- `public TextAnchor textAnchor; // 0x2C`
- `public bool alignByGeometry; // 0x30`
- `public bool resizeTextForBestFit; // 0x31`
- `public int resizeTextMinSize; // 0x34`
- `public int resizeTextMaxSize; // 0x38`
- `public bool updateBounds; // 0x3C`
- `public VerticalWrapMode verticalOverflow; // 0x40`
- `public HorizontalWrapMode horizontalOverflow; // 0x44`
- `public Vector2 generationExtents; // 0x48`
- `public Vector2 pivot; // 0x50`
- `public bool generateOutOfBounds; // 0x58`

**方法**

- `private bool CompareColors(Color left, Color right) { }`
- `private bool CompareVector2(Vector2 left, Vector2 right) { }`
- `public bool Equals(TextGenerationSettings other) { }`

## `TextGenerator` (TypeDefIndex 4083)

**字段**

- `internal IntPtr m_Ptr; // 0x10`
- `private string m_LastString; // 0x18`
- `private TextGenerationSettings m_LastSettings; // 0x20`
- `private bool m_HasGenerated; // 0x80`
- `private TextGenerationError m_LastValid; // 0x84`
- `private readonly List<UIVertex> m_Verts; // 0x88`
- `private readonly List<UICharInfo> m_Characters; // 0x90`
- `private readonly List<UILineInfo> m_Lines; // 0x98`
- `private bool m_CachedVerts; // 0xA0`
- `private bool m_CachedCharacters; // 0xA1`
- `private bool m_CachedLines; // 0xA2`

**方法**

- `protected override void Finalize() { }`
- `public int get_characterCountVisible() { }`
- `private TextGenerationSettings ValidatedSettings(TextGenerationSettings settings) { }`
- `public void Invalidate() { }`
- `public void GetCharacters(List<UICharInfo> characters) { }`
- `public void GetLines(List<UILineInfo> lines) { }`
- `public void GetVertices(List<UIVertex> vertices) { }`
- `public float GetPreferredWidth(string str, TextGenerationSettings settings) { }`
- `public float GetPreferredHeight(string str, TextGenerationSettings settings) { }`
- `public bool PopulateWithErrors(string str, TextGenerationSettings settings, GameObject context) { }`
- `public bool Populate(string str, TextGenerationSettings settings) { }`
- `private TextGenerationError PopulateWithError(string str, TextGenerationSettings settings) { }`
- `private TextGenerationError PopulateAlways(string str, TextGenerationSettings settings) { }`
- `public IList<UIVertex> get_verts() { }`
- `public IList<UICharInfo> get_characters() { }`
- `public IList<UILineInfo> get_lines() { }`
- `public Rect get_rectExtents() { }`
- `public int get_characterCount() { }`
- `public int get_lineCount() { }`
- `private static IntPtr Internal_Create() { }`
- `private static void Internal_Destroy(IntPtr ptr) { }`
- `internal bool Populate_Internal(string str, Font font, Color color, int fontSize, float scaleFactor, float lineSpacing, FontStyle style, bool richText, bool resizeTextForBestFit, int resizeTextMinSize, int resizeTextMaxSize, int verticalOverFlow, int horizontalOverflow, bool updateBounds, TextAnchor anchor, float extentsX, float extentsY, float pivotX, float pivotY, bool generateOutOfBounds, bool alignByGeometry, out uint error) { }`
- `internal bool Populate_Internal(string str, Font font, Color color, int fontSize, float scaleFactor, float lineSpacing, FontStyle style, bool richText, bool resizeTextForBestFit, int resizeTextMinSize, int resizeTextMaxSize, VerticalWrapMode verticalOverFlow, HorizontalWrapMode horizontalOverflow, bool updateBounds, TextAnchor anchor, Vector2 extents, Vector2 pivot, bool generateOutOfBounds, bool alignByGeometry, out TextGenerationError error) { }`
- `private void GetVerticesInternal(object vertices) { }`
- `private void GetCharactersInternal(object characters) { }`
- `private void GetLinesInternal(object lines) { }`
- `private void get_rectExtents_Injected(out Rect ret) { }`
- `private bool Populate_Internal_Injected(string str, Font font, ref Color color, int fontSize, float scaleFactor, float lineSpacing, FontStyle style, bool richText, bool resizeTextForBestFit, int resizeTextMinSize, int resizeTextMaxSize, int verticalOverFlow, int horizontalOverflow, bool updateBounds, TextAnchor anchor, float extentsX, float extentsY, float pivotX, float pivotY, bool generateOutOfBounds, bool alignByGeometry, out uint error) { }`

## `TextAnchor` (TypeDefIndex 4084)

**字段**

- `public int value__; // 0x0`

## `HorizontalWrapMode` (TypeDefIndex 4085)

**字段**

- `public int value__; // 0x0`

## `VerticalWrapMode` (TypeDefIndex 4086)

**字段**

- `public int value__; // 0x0`

## `UICharInfo` (TypeDefIndex 4087)

**字段**

- `public Vector2 cursorPos; // 0x0`
- `public float charWidth; // 0x8`

## `UILineInfo` (TypeDefIndex 4088)

**字段**

- `public int startCharIdx; // 0x0`
- `public int height; // 0x4`
- `public float topY; // 0x8`
- `public float leading; // 0xC`

## `UIVertex` (TypeDefIndex 4089)

**字段**

- `public Vector3 position; // 0x0`
- `public Vector3 normal; // 0xC`
- `public Vector4 tangent; // 0x18`
- `public Color32 color; // 0x28`
- `public Vector4 uv0; // 0x2C`
- `public Vector4 uv1; // 0x3C`
- `public Vector4 uv2; // 0x4C`
- `public Vector4 uv3; // 0x5C`
- `private static readonly Color32 s_DefaultColor; // 0x0`
- `private static readonly Vector4 s_DefaultTangent; // 0x4`
- `public static UIVertex simpleVert; // 0x14`

## `Font.FontTextureRebuildCallback` (TypeDefIndex 4090)

**方法**

- `public virtual void Invoke() { }`

## `Font` (TypeDefIndex 4091)

**字段**

- `private static Action<Font> textureRebuilt; // 0x0`
- `private Font.FontTextureRebuildCallback m_FontTextureRebuildCallback; // 0x18`

**方法**

- `public static void add_textureRebuilt(Action<Font> value) { }`
- `public static void remove_textureRebuilt(Action<Font> value) { }`
- `public Material get_material() { }`
- `public bool get_dynamic() { }`
- `public int get_fontSize() { }`
- `internal static void InvokeTextureRebuilt_Internal(Font font) { }`
- `public bool HasCharacter(char c) { }`
- `private bool HasCharacter(int c) { }`
- `private static void Internal_CreateFont(Font self, string name) { }`

## `TouchPhase` (TypeDefIndex 4093)

**字段**

- `public int value__; // 0x0`

## `IMECompositionMode` (TypeDefIndex 4094)

**字段**

- `public int value__; // 0x0`

## `TouchType` (TypeDefIndex 4095)

**字段**

- `public int value__; // 0x0`

## `Touch` (TypeDefIndex 4096)

**字段**

- `private int m_FingerId; // 0x0`
- `private Vector2 m_Position; // 0x4`
- `private Vector2 m_RawPosition; // 0xC`
- `private Vector2 m_PositionDelta; // 0x14`
- `private float m_TimeDelta; // 0x1C`
- `private int m_TapCount; // 0x20`
- `private TouchPhase m_Phase; // 0x24`
- `private TouchType m_Type; // 0x28`
- `private float m_Pressure; // 0x2C`
- `private float m_maximumPossiblePressure; // 0x30`
- `private float m_Radius; // 0x34`
- `private float m_RadiusVariance; // 0x38`
- `private float m_AltitudeAngle; // 0x3C`
- `private float m_AzimuthAngle; // 0x40`

**方法**

- `public int get_fingerId() { }`
- `public Vector2 get_position() { }`
- `public void set_position(Vector2 value) { }`
- `public Vector2 get_rawPosition() { }`
- `public void set_rawPosition(Vector2 value) { }`
- `public Vector2 get_deltaPosition() { }`
- `public void set_deltaPosition(Vector2 value) { }`
- `public float get_deltaTime() { }`
- `public int get_tapCount() { }`
- `public TouchPhase get_phase() { }`
- `public float get_pressure() { }`
- `public float get_maximumPossiblePressure() { }`
- `public TouchType get_type() { }`
- `public float get_altitudeAngle() { }`
- `public float get_azimuthAngle() { }`
- `public float get_radius() { }`
- `public float get_radiusVariance() { }`

## `PenStatus` (TypeDefIndex 4097)

**字段**

- `public int value__; // 0x0`

## `PenEventType` (TypeDefIndex 4098)

**字段**

- `public int value__; // 0x0`

## `PenData` (TypeDefIndex 4099)

**字段**

- `public Vector2 position; // 0x0`
- `public Vector2 tilt; // 0x8`
- `public PenStatus penStatus; // 0x10`
- `public float twist; // 0x14`
- `public float pressure; // 0x18`
- `public PenEventType contactType; // 0x1C`
- `public Vector2 deltaPos; // 0x20`

## `CameraRaycastHelper` (TypeDefIndex 4100)

**方法**

- `internal static GameObject RaycastTry(Camera cam, Ray ray, float distance, int layerMask) { }`
- `internal static GameObject RaycastTry2D(Camera cam, Ray ray, float distance, int layerMask) { }`
- `private static GameObject RaycastTry_Injected(Camera cam, ref Ray ray, float distance, int layerMask) { }`
- `private static GameObject RaycastTry2D_Injected(Camera cam, ref Ray ray, float distance, int layerMask) { }`

## `Input` (TypeDefIndex 4101)

**方法**

- `public static float GetAxis(string axisName) { }`
- `public static float GetAxisRaw(string axisName) { }`
- `public static bool GetButtonDown(string buttonName) { }`
- `public static bool GetMouseButton(int button) { }`
- `public static bool GetMouseButtonDown(int button) { }`
- `public static bool GetMouseButtonUp(int button) { }`
- `public static Touch GetTouch(int index) { }`
- `public static PenData GetLastPenContactEvent() { }`
- `public static void ClearLastPenContactEvent() { }`
- `public static bool get_anyKey() { }`
- `public static Vector3 get_mousePosition() { }`
- `public static Vector2 get_mouseScrollDelta() { }`
- `public static IMECompositionMode get_imeCompositionMode() { }`
- `public static void set_imeCompositionMode(IMECompositionMode value) { }`
- `public static string get_compositionString() { }`
- `public static Vector2 get_compositionCursorPos() { }`
- `public static void set_compositionCursorPos(Vector2 value) { }`
- `public static bool get_mousePresent() { }`
- `public static int get_touchCount() { }`
- `public static bool get_touchSupported() { }`
- `internal static bool CheckDisabled() { }`
- `private static void GetTouch_Injected(int index, out Touch ret) { }`
- `private static void GetLastPenContactEvent_Injected(out PenData ret) { }`
- `private static void get_mousePosition_Injected(out Vector3 ret) { }`
- `private static void get_mouseScrollDelta_Injected(out Vector2 ret) { }`
- `private static void get_compositionCursorPos_Injected(out Vector2 ret) { }`
- `private static void set_compositionCursorPos_Injected(ref Vector2 value) { }`

## `SendMouseEvents.HitInfo` (TypeDefIndex 4102)

**字段**

- `public GameObject target; // 0x0`
- `public Camera camera; // 0x8`

**方法**

- `public void SendMessage(string name) { }`
- `public static bool op_Implicit(SendMouseEvents.HitInfo exists) { }`
- `public static bool Compare(SendMouseEvents.HitInfo lhs, SendMouseEvents.HitInfo rhs) { }`

## `SendMouseEvents` (TypeDefIndex 4103)

**字段**

- `private static bool s_MouseUsed; // 0x0`
- `private static readonly SendMouseEvents.HitInfo[] m_LastHit; // 0x8`
- `private static readonly SendMouseEvents.HitInfo[] m_MouseDownHit; // 0x10`
- `private static readonly SendMouseEvents.HitInfo[] m_CurrentHit; // 0x18`
- `private static Camera[] m_Cameras; // 0x20`
- `public static Func<KeyValuePair<int, Vector2>> s_GetMouseState; // 0x28`
- `private static Vector2 s_MousePosition; // 0x30`
- `private static bool s_MouseButtonPressedThisFrame; // 0x38`
- `private static bool s_MouseButtonIsPressed; // 0x39`

**方法**

- `private static void UpdateMouse() { }`
- `private static void SetMouseMoved() { }`
- `private static void DoSendMouseEvents(int skipRTCameras) { }`
- `private static void SendEvents(int i, SendMouseEvents.HitInfo hit) { }`
- `internal static bool GetKeyString__Unmanaged(byte* name, int nameLen) { }`
- `internal static bool GetKeyUpString__Unmanaged(byte* name, int nameLen) { }`
- `internal static bool GetKeyDownString__Unmanaged(byte* name, int nameLen) { }`
- `internal static float GetAxis(string axisName) { }`
- `internal static float GetAxis__Unmanaged(byte* axisName, int axisNameLen) { }`
- `internal static float GetAxisRaw(string axisName) { }`
- `internal static float GetAxisRaw__Unmanaged(byte* axisName, int axisNameLen) { }`
- `internal static bool GetButton__Unmanaged(byte* buttonName, int buttonNameLen) { }`
- `internal static bool GetButtonDown(string buttonName) { }`
- `internal static byte GetButtonDown__Unmanaged(byte* buttonName, int buttonNameLen) { }`
- `internal static bool GetButtonUp__Unmanaged(byte* buttonName, int buttonNameLen) { }`

## `AssetFileNameExtensionAttribute` (TypeDefIndex 4106)

## `ThreadAndSerializationSafeAttribute` (TypeDefIndex 4107)

## `WritableAttribute` (TypeDefIndex 4108)

## `UnityEngineModuleAssembly` (TypeDefIndex 4109)

## `NativeClassAttribute` (TypeDefIndex 4110)

**方法**

- `private void set_QualifiedNativeName(string value) { }`
- `private void set_Declaration(string value) { }`

## `UnityString` (TypeDefIndex 4111)

**方法**

- `public static string Format(string fmt, object[] args) { }`

## `VisibleToOtherModulesAttribute` (TypeDefIndex 4112)

## `NativeConditionalAttribute` (TypeDefIndex 4113)

**方法**

- `public void set_Condition(string value) { }`
- `public void set_Enabled(bool value) { }`

## `NativeHeaderAttribute` (TypeDefIndex 4114)

**方法**

- `public void set_Header(string value) { }`

## `NativeNameAttribute` (TypeDefIndex 4115)

**方法**

- `public void set_Name(string value) { }`

## `NativeWritableSelfAttribute` (TypeDefIndex 4116)

**方法**

- `public void set_WritableSelf(bool value) { }`

## `NativeMethodAttribute` (TypeDefIndex 4117)

**方法**

- `public void set_Name(string value) { }`
- `public void set_IsThreadSafe(bool value) { }`
- `public void set_IsFreeFunction(bool value) { }`
- `public void set_ThrowsException(bool value) { }`
- `public void set_HasExplicitThis(bool value) { }`

## `TargetType` (TypeDefIndex 4118)

**字段**

- `public int value__; // 0x0`

## `NativePropertyAttribute` (TypeDefIndex 4119)

**方法**

- `public void set_TargetType(TargetType value) { }`

## `CodegenOptions` (TypeDefIndex 4120)

**字段**

- `public int value__; // 0x0`

## `NativeAsStructAttribute` (TypeDefIndex 4121)

## `NativeTypeAttribute` (TypeDefIndex 4122)

**方法**

- `public void set_Header(string value) { }`
- `public void set_IntermediateScriptingStructName(string value) { }`
- `public void set_CodegenOptions(CodegenOptions value) { }`

## `NotNullAttribute` (TypeDefIndex 4123)

**方法**

- `public void set_Exception(string value) { }`

## `UnmarshalledAttribute` (TypeDefIndex 4124)

## `FreeFunctionAttribute` (TypeDefIndex 4125)

## `ThreadSafeAttribute` (TypeDefIndex 4126)

## `StaticAccessorType` (TypeDefIndex 4127)

**字段**

- `public int value__; // 0x0`

## `StaticAccessorAttribute` (TypeDefIndex 4128)

**方法**

- `public void set_Name(string value) { }`
- `public void set_Type(StaticAccessorType value) { }`

## `NativeThrowsAttribute` (TypeDefIndex 4129)

**方法**

- `public void set_ThrowsException(bool value) { }`

## `IgnoreAttribute` (TypeDefIndex 4130)

**方法**

- `public void set_DoesNotContributeToSize(bool value) { }`

## `PreventReadOnlyInstanceModificationAttribute` (TypeDefIndex 4131)

## `UsedByNativeCodeAttribute` (TypeDefIndex 4132)

## `RequiredByNativeCodeAttribute` (TypeDefIndex 4133)

**方法**

- `public void set_Optional(bool value) { }`
- `public void set_GenerateProxy(bool value) { }`

## `AudioSettings.AudioConfigurationChangeHandler` (TypeDefIndex 4135)

**字段**

- `private static bool _stopAudioOutputOnMute; // 0x1`
- `private static Action<bool> OnMuteStateChanged; // 0x8`

**方法**

- `public virtual void Invoke(bool deviceWasChanged) { }`
- `public static bool get_muteState() { }`
- `private static void set_muteState(bool value) { }`
- `public static bool get_stopAudioOutputOnMute() { }`
- `internal static void InvokeOnMuteStateChanged(bool mute) { }`
- `internal static bool InvokeIsStopAudioOutputOnMuteEnabled() { }`
- `public static void StartAudioOutput() { }`
- `public static void StopAudioOutput() { }`

## `AudioSettings` (TypeDefIndex 4137)

**字段**

- `private static AudioSettings.AudioConfigurationChangeHandler OnAudioConfigurationChanged; // 0x0`
- `private static Action OnAudioSystemShuttingDown; // 0x8`
- `private static Action OnAudioSystemStartedUp; // 0x10`

**方法**

- `internal static void InvokeOnAudioConfigurationChanged(bool deviceWasChanged) { }`
- `internal static void InvokeOnAudioSystemShuttingDown() { }`
- `internal static void InvokeOnAudioSystemStartedUp() { }`
- `internal static bool StartAudioOutput() { }`
- `internal static bool StopAudioOutput() { }`

## `AudioClip.PCMReaderCallback` (TypeDefIndex 4138)

**方法**

- `public virtual void Invoke(float[] data) { }`

## `AudioClip.PCMSetPositionCallback` (TypeDefIndex 4139)

**方法**

- `public virtual void Invoke(int position) { }`

## `AudioClip` (TypeDefIndex 4140)

**字段**

- `private AudioClip.PCMReaderCallback m_PCMReaderCallback; // 0x18`
- `private AudioClip.PCMSetPositionCallback m_PCMSetPositionCallback; // 0x20`

**方法**

- `private void InvokePCMReaderCallback_Internal(float[] data) { }`
- `private void InvokePCMSetPositionCallback_Internal(int position) { }`

## `AudioBehaviour` (TypeDefIndex 4141)

## `AudioListener` (TypeDefIndex 4142)

**方法**

- `public static void set_volume(float value) { }`

## `AudioSource` (TypeDefIndex 4143)

**方法**

- `private static void PlayHelper(AudioSource source, ulong delay) { }`
- `private static void PlayOneShotHelper(AudioSource source, AudioClip clip, float volumeScale) { }`
- `private void Stop(bool stopOneShots) { }`
- `public void set_volume(float value) { }`
- `public void set_clip(AudioClip value) { }`
- `public void Play() { }`
- `public void PlayOneShot(AudioClip clip) { }`
- `public void PlayOneShot(AudioClip clip, float volumeScale) { }`
- `public void Stop() { }`
- `public bool get_isPlaying() { }`
- `public void set_loop(bool value) { }`
- `public void set_playOnAwake(bool value) { }`

## `AudioSampleProvider.SampleFramesHandler` (TypeDefIndex 4144)

**方法**

- `public virtual void Invoke(AudioSampleProvider provider, uint sampleFrameCount) { }`

## `AudioSampleProvider` (TypeDefIndex 4145)

**字段**

- `private AudioSampleProvider.SampleFramesHandler sampleFramesAvailable; // 0x10`
- `private AudioSampleProvider.SampleFramesHandler sampleFramesOverflow; // 0x18`

**方法**

- `private void InvokeSampleFramesAvailable(int sampleFrameCount) { }`
- `private void InvokeSampleFramesOverflow(int droppedSampleFrameCount) { }`

## `AudioClipPlayable` (TypeDefIndex 4146)

**字段**

- `private PlayableHandle m_Handle; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AudioClipPlayable other) { }`

## `AudioMixerPlayable` (TypeDefIndex 4147)

**字段**

- `private PlayableHandle m_Handle; // 0x0`

**方法**

- `public PlayableHandle GetHandle() { }`
- `public bool Equals(AudioMixerPlayable other) { }`

## `AudioPlayableOutput` (TypeDefIndex 4148)

**字段**

- `private PlayableOutputHandle m_Handle; // 0x0`

**方法**

- `private static string ToJsonInternal(object obj, bool prettyPrint) { }`
- `private static object FromJsonInternal(string json, object objectToOverwrite, Type type) { }`
- `public static string ToJson(object obj, bool prettyPrint) { }`
- `public static object FromJson(string json, Type type) { }`

## `Tilemap` (TypeDefIndex 4152)

## `TilemapRenderer` (TypeDefIndex 4153)

## `GridLayout` (TypeDefIndex 4155)

## `SpriteShapeRenderer` (TypeDefIndex 4157)

## `ASN1` (TypeDefIndex 4159)

**字段**

- `private byte m_nTag; // 0x10`
- `private byte[] m_aValue; // 0x18`
- `private ArrayList elist; // 0x20`

**方法**

- `public int get_Count() { }`
- `public byte get_Tag() { }`
- `public byte[] get_Value() { }`
- `public void set_Value(byte[] value) { }`
- `public ASN1 Add(ASN1 asn1) { }`
- `public virtual byte[] GetBytes() { }`
- `protected void Decode(byte[] asn1, ref int anPos, int anLength) { }`
- `protected void DecodeTLV(byte[] asn1, ref int pos, out byte tag, out int length, out byte[] content) { }`
- `public ASN1 get_Item(int index) { }`
- `public override string ToString() { }`
- `public static ASN1 FromInt32(int value) { }`
- `public static int ToInt32(ASN1 asn1) { }`
- `public static string ToOid(ASN1 asn1) { }`

## `BitConverterLE` (TypeDefIndex 4161)

**方法**

- `private static byte[] GetUIntBytes(byte* bytes) { }`
- `internal static byte[] GetBytes(int value) { }`

## `CryptoConvert` (TypeDefIndex 4162)

**方法**

- `public static string ToHex(byte[] input) { }`

## `XmlReader` (TypeDefIndex 4164)

**字段**

- `private static uint IsTextualNodeBitmap; // 0x0`
- `private static uint CanReadContentAsBitmap; // 0x4`
- `private static uint HasValueBitmap; // 0x8`

## `XmlNode` (TypeDefIndex 4165)

## `ConfigurationElement` (TypeDefIndex 4167)

## `ConfigurationSection` (TypeDefIndex 4168)

## `ConfigurationSaveMode` (TypeDefIndex 4169)

**字段**

- `public int value__; // 0x0`

## `ConfigurationPropertyCollection` (TypeDefIndex 4170)

## `ConfigurationElementCollection` (TypeDefIndex 4171)

## `ConfigurationCollectionAttribute` (TypeDefIndex 4172)

## `ConfigurationSectionGroup` (TypeDefIndex 4173)

## `IgnoreSection` (TypeDefIndex 4174)

## `ThrowStub` (TypeDefIndex 4175)

**方法**

- `public static void ThrowNotSupportedException() { }`

## `IActivationFactory` (TypeDefIndex 4176)

**方法**

- `public override object ActivateInstance() { }`

## `__Il2CppComObject` (TypeDefIndex 4177)

**方法**

- `protected override void Finalize() { }`

## `__Il2CppComDelegate` (TypeDefIndex 4178)

**方法**

- `protected override void Finalize() { }`

## `__Il2CppFullySharedGenericType` (TypeDefIndex 4179)

## `__Il2CppFullySharedGenericStructType` (TypeDefIndex 4180)

