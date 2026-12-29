/**
 * The REDnode SDK: a Node.js API for scripting Cyberpunk 2077.
 *
 * REDnode has two tiers:
 *
 * - **Tier 2 (async mods)** run in Node, in the REDnode host outside the game.
 *   They observe events, query game state and send commands through {@link game},
 *   and build overlay windows with {@link ui}. Nothing they do blocks the game.
 *   Overlay apps use the same {@link game} calls.
 * - **Tier 1 (interceptors)** run inside the game, in a sandbox, while a hooked
 *   function is executing. They can change arguments or cancel the call. Define
 *   them with {@link defineInterceptor}.
 *
 * A Tier 2 mod can steer a Tier 1 interceptor by pushing parameters to it with
 * {@link interceptor}.
 *
 * **Status:** {@link game} and {@link ui} work in the overlay host since
 * overlay phase O6a, and {@link api}, the generic game API, since O6b. Tier 1
 * interceptors are still a design and throw.
 *
 * @packageDocumentation
 */

export { game } from "./game.js";
export type { Game, GameEvent, GameState, EventHandler, Unsubscribe, Player, Audio, Vector3, CombatEvent, NpcDownedEvent, DownedBy, SaveInfo, SaveList, SaveTarget, SaveLoadResult, SaveMadeResult, SaveDeletedResult } from "./game.js";
export { ui } from "./ui.js";
export { api } from "./api.js";
export { pkg, secrets, kernel, channel } from "./pkg.js";
export { agent, AGENT_CONTEXT_LIMIT, AGENT_PROMPT_LIMIT } from "./agent.js";
export { service, use } from "./service.js";
export type { ServiceInfo, ProviderInfo, ServiceCaller, ServiceCallOptions, ServiceHandle, ServiceDescription, FunctionDescriptor, ParamDescriptor, EventDescriptor, Schema } from "./service.js";
export { world } from "./world.js";
export type { EntityId, WorldPoint, WorldRotation, SpawnOptions, Spawned, EntityEventName, NearEntity, NearOptions, EntityFiles, BoneTransform, Bone, ComponentBones, BonesRead, BonesOptions, SpawnedEntry, LoadResult, PinOptions, PinEntry, PinStyle, PinLabel, GoToResult, PinSetSaved, PinSetLoaded, WorldNode, Place, PickOptions, PickResult, RayHit, NodeRegistryState, NodeHighlight, UseWorkspotOptions, WorkspotResult, JumpWorkspotOptions, StopWorkspotOptions, WorkspotState, WeatherState, SetWeatherOptions, SetWeatherResult } from "./world.js";
export type { WorkspotClip, WriteWorkspotOptions, WorkspotEntry, WrittenWorkspot } from "./workspot.js";
export type { Scene, SceneObject } from "./scene.js";
export type { AgentAnswer, AskOptions, AgentRequest, AgentResult, AgentModel, AgentTestSession } from "./agent.js";
export type { PackageInfo, KernelMcp, KernelBridge, Requirement, AskSharedOptions } from "./pkg.js";
export { tweakdb } from "./tweakdb.js";
export type { TweakId, Flat, RecordTypeName } from "./tweakdb.js";
export { audio } from "./audio.js";
export { ink, InkMarkupError } from "./ink.js";
export { quests, journal } from "./quests.js";
export { scenes } from "./scenes.js";
export type { ScenePlayOptions, ScenePlayResult } from "./scenes.js";
export type { SpeakLine, SpeakOptions, SpeakResult, SpeakSetupOptions, SpeakSetupResult } from "./speak.js";
export type { FactChange, JournalState, JournalEntry, JournalKind } from "./quests.js";
export { quickhacks } from "./quickhacks.js";
export { input } from "./input.js";
export type { GamepadButton, GamepadState } from "./input.js";
export type { QuickhackTarget, QuickhackUse, QuickhackFunctions, QuickhackDefine } from "./quickhacks.js";
export type { PlayEffectOptions, PlayingEffect } from "./effects.js";
export { t, LocalText, languageTag, loc } from "./i18n.js";
export type { Language, TextParams, Loc } from "./i18n.js";
export type { InkAnchor, InkColor, InkTone, InkTextStyle, InkAlign, InkSource, InkProps, InkTextProps, InkContainerProps, InkImageProps, InkBarProps, InkListProps, InkNode, InkMount, InkMountOptions, InkView, InkBox, InkLayerInfo, InkTreeNode, InkReadResult, InkWidgetInfo, InkHit, InkTryProp, InkTryValue } from "./ink.js";
export { archives } from "./archives.js";
export { admin } from "./admin.js";
export type { TaskRow, TaskList, ToolInfo, ToolGroup, ToolList, ModMode, InstalledPackage, ModLogLine } from "./admin.js";
export type { ReloadOptions, ReloadResult, SoundState } from "./archives.js";
export type { Sound, SoundCategory, SoundEnd, SoundInfo, PlayOptions, TraceBatch, PostedEvent, GameSound, SoundSearch, SoundEventInfo } from "./audio.js";
export type { GameRef, ApiExtras } from "./api.js";
export type {
  Anchor,
  UiNode,
  UiWindow,
  WindowOptions,
  WindowChanges,
  TitleButton,
  TitleIcon,
  TextProps,
  ButtonProps,
  ToggleProps,
  SliderProps,
  InputProps,
  ProgressProps,
  ListProps,
  ImageProps,
  ImageSetProps,
  UiImage,
  UiList,
  Hotkey,
  HotkeyOptions,
} from "./ui.js";
export { defineInterceptor, interceptor } from "./interceptor.js";
export type {
  InterceptorDefinition,
  InterceptorContext,
  InterceptorControl,
} from "./interceptor.js";
