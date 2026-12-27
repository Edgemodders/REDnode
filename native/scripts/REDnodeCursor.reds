// Spike S1 of the semi-native apps (REDnode docs/semi-native.md): the game's own cursor. Each time the
// game moves its cursor, the plugin gets the new position (REDnode_GameCursor), so the overlay can
// draw a copy where the game draws it, every frame. REDnodeGameCursor answers the Cursor spike app's
// questions through rtti.call: the cursor's state (its context, such as Hover, whether it shows,
// its type and sizes) and hiding the game's own cursor image. Only wraps and adds: the game's
// cursor behaves as before.

public static native func REDnode_GameCursor(cursor: wref<IScriptable>, x: Float, y: Float) -> Void
public static native func REDnode_GameCursorController() -> wref<IScriptable>

@wrapMethod(CursorGameController)
protected cb func OnSetCursorPosition(const pos: Vector2) -> Bool {
  let result = wrappedMethod(pos);
  REDnode_GameCursor(this, pos.X, pos.Y);
  return result;
}

@addMethod(CursorGameController)
public func REDnodeCursorState() -> String {
  let root: ref<inkWidget> = this.GetRootWidget();
  let rootSize: Vector2 = root.GetSize();
  let mainSize: Vector2;
  let mainScale: Vector2;
  let mainOpacity: Float = -1.0;
  if IsDefined(this.m_cursorRoot) {
    mainSize = inkWidgetRef.GetSize(this.m_cursorRoot.m_mainCursor);
    mainScale = inkWidgetRef.GetScale(this.m_cursorRoot.m_mainCursor);
    mainOpacity = inkWidgetRef.GetOpacity(this.m_cursorRoot.m_mainCursor);
  }
  let info: ref<inkCursorInfo> = root.GetUserData(n"inkCursorInfo") as inkCursorInfo;
  let infoPos: String = "null";
  if IsDefined(info) {
    infoPos = "[" + FloatToString(info.pos.X) + "," + FloatToString(info.pos.Y) + "]";
  }
  return "{\"context\":\"" + NameToString(this.m_currentContext) + "\""
    + ",\"visible\":" + (this.m_isCursorVisible ? "true" : "false")
    + ",\"type\":\"" + NameToString(this.GetCursorType()) + "\""
    + ",\"margin\":[" + FloatToString(this.m_margin.left) + "," + FloatToString(this.m_margin.top) + "]"
    + ",\"infoPos\":" + infoPos
    + ",\"rootSize\":[" + FloatToString(rootSize.X) + "," + FloatToString(rootSize.Y) + "]"
    + ",\"mainSize\":[" + FloatToString(mainSize.X) + "," + FloatToString(mainSize.Y) + "]"
    + ",\"mainScale\":[" + FloatToString(mainScale.X) + "," + FloatToString(mainScale.Y) + "]"
    + ",\"mainOpacity\":" + FloatToString(mainOpacity)
    + ",\"hasRoot\":" + (IsDefined(this.m_cursorRoot) ? "true" : "false") + "}";
}

@addMethod(CursorGameController)
public func REDnodeCursorHide(hidden: Bool) -> Bool {
  if !IsDefined(this.m_cursorRoot) {
    return false;
  }
  inkWidgetRef.SetOpacity(this.m_cursorRoot.m_mainCursor, hidden ? 0.0 : 1.0);
  return true;
}

public class REDnodeGameCursor extends IScriptable {

  // The cursor's state as JSON text, or "{}" when the game has moved no cursor yet.
  public static func State() -> String {
    let held: ref<IScriptable> = REDnode_GameCursorController();
    let cursor = held as CursorGameController;
    if !IsDefined(cursor) {
      return "{}";
    }
    return cursor.REDnodeCursorState();
  }

  // Hides or shows the game's own cursor image (its opacity). False when there is no cursor.
  public static func Hide(hidden: Bool) -> Bool {
    let held: ref<IScriptable> = REDnode_GameCursorController();
    let cursor = held as CursorGameController;
    if !IsDefined(cursor) {
      return false;
    }
    return cursor.REDnodeCursorHide(hidden);
  }
}
