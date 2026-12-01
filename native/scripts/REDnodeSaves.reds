// REDnode #57 step 1: the game's list of saves, for tests an assistant runs (docs/world.md,
// "Saves and loading (#57)").
//
// The game's load menu asks the system requests handler for its saves (RequestSavesForLoad) and
// hears them through two callbacks: OnSavesForLoadReady with every save's name (its place in the
// list is the saveIndex LoadSavedGame takes), and OnSaveMetadataReady once per save with its
// details. This listener takes the same callbacks and sends each as a REDnode game event with a
// JSON text (REDnode_EntityText, declared in REDnodeQuickhacks.reds):
//
// "saves.list"  ["ManualSave-3", "AutoSave-0", ...], in the game's order
// "saves.meta"  { index, name, location, quest, type, timestamp, playTime, level, valid, modded, version }
//
// A package registers it itself (RegisterToCallback on the handler, through api): nothing here
// runs until asked, and nothing is kept between asks.

public class REDnodeSavesListener extends IScriptable {

  protected cb func OnSavesForLoadReady(saves: array<String>) -> Bool {
    let text = "[";
    let i = 0;
    while i < ArraySize(saves) {
      if i > 0 {
        text += ",";
      }
      text += "\"" + REDnodeSavesListener.Escape(saves[i]) + "\"";
      i += 1;
    }
    text += "]";
    let none: EntityID;
    REDnode_EntityText("saves.list", none, text);
    return true;
  }

  protected cb func OnSaveMetadataReady(info: ref<SaveMetadataInfo>) -> Bool {
    if !IsDefined(info) {
      return true;
    }
    let text = "{\"index\":" + IntToString(info.saveIndex)
      + ",\"name\":\"" + REDnodeSavesListener.Escape(info.internalName) + "\""
      + ",\"location\":\"" + REDnodeSavesListener.Escape(info.locationName) + "\""
      + ",\"quest\":\"" + REDnodeSavesListener.Escape(info.trackedQuest) + "\""
      + ",\"type\":" + IntToString(EnumInt(info.saveType))
      + ",\"timestamp\":\"" + ToString(info.timestamp) + "\""
      + ",\"playTime\":" + FloatToString(Cast<Float>(info.playTime))
      + ",\"level\":" + FloatToString(Cast<Float>(info.level))
      + ",\"valid\":" + (info.isValid ? "true" : "false")
      + ",\"modded\":" + (info.isModded ? "true" : "false")
      + ",\"version\":\"" + REDnodeSavesListener.Escape(info.gameVersion) + "\"}";
    let none: EntityID;
    REDnode_EntityText("saves.meta", none, text);
    return true;
  }

  // REDnode 0.84.0 (Save Manager): a save made through ManualSave ("saves.saved") and a save deleted
  // through DeleteSavedGame ("saves.deleted"), as the game's own menus hear them.
  protected cb func OnSavingComplete(success: Bool, locks: array<gameSaveLock>) -> Bool {
    let reasons = "[";
    let i = 0;
    while i < ArraySize(locks) {
      if i > 0 {
        reasons += ",";
      }
      reasons += "\"" + EnumValueToString("gameSaveLockReason", Cast<Int64>(EnumInt(locks[i].reason))) + "\"";
      i += 1;
    }
    reasons += "]";
    let none: EntityID;
    REDnode_EntityText("saves.saved", none, "{\"success\":" + (success ? "true" : "false") + ",\"locks\":" + reasons + "}");
    return true;
  }

  protected cb func OnSaveDeleted(result: Bool, idx: Int32) -> Bool {
    let none: EntityID;
    REDnode_EntityText("saves.deleted", none, "{\"result\":" + (result ? "true" : "false") + ",\"index\":" + IntToString(idx) + "}");
    return true;
  }

  // Text inside a JSON string: backslashes and quotes escaped, line breaks as spaces.
  private static func Escape(s: String) -> String {
    let out = StrReplaceAll(s, "\\", "\\\\");
    out = StrReplaceAll(out, "\"", "\\\"");
    out = StrReplaceAll(out, "\n", " ");
    return StrReplaceAll(out, "\r", " ");
  }
}

// REDnode 0.83.4 (#57, 57b): a load outside a game goes through the main menu, as its own Load
// menu makes it.
//
// At the main menu the game's Load menu first prepares the save's loading screen
// (PreSpawnInitialLoadingScreen, with the id in the save's metadata), then loads with the menu's
// own LoadSaveInGame. The game's scripts never call the system requests handler's LoadSavedGame:
// from the main menu, or from the opening "press Space" screen before it, it loads the world
// behind a loading screen that never ends (57b's runs on 2026-12-01). The main menu's controller
// (SingleplayerMenuGameController) is kept by the plugin, weakly, from its OnInitialize; the host
// calls Load. 0.83.3 kept it in a ScriptableSystem, which was not found in that run.

public static native func REDnode_KeepTitleMenu(menu: wref<IScriptable>) -> Void
public static native func REDnode_TitleMenu() -> wref<IScriptable>

public class REDnodeTitleMenu extends IScriptable {

  // Prepares the save's loading screen and loads the save through the main menu. False when the
  // main menu is not open (the opening screen, a game): nothing is done.
  public static func Load(index: Int32, loadingScreen: Uint64) -> Bool {
    let held: ref<IScriptable> = REDnode_TitleMenu();
    let menu = held as SingleplayerMenuGameController;
    if !IsDefined(menu) {
      return false;
    }
    if loadingScreen != 0ul {
      menu.PreSpawnInitialLoadingScreen(loadingScreen);
    }
    menu.LoadSaveInGame(index);
    return true;
  }

  // Whether the main menu is open, for the host to say so before a load.
  public static func IsOpen() -> Bool {
    let held: ref<IScriptable> = REDnode_TitleMenu();
    return IsDefined(held as SingleplayerMenuGameController);
  }
}

@wrapMethod(SingleplayerMenuGameController)
protected cb func OnInitialize() -> Bool {
  let result = wrappedMethod();
  REDnode_KeepTitleMenu(this);
  return result;
}
