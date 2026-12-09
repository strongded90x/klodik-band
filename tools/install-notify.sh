#!/usr/bin/env bash
# Установка .rpk Клодика на Xiaomi Smart Band 10 через Notify for Xiaomi (com.mc.xiaomi1).
# Та же проверенная процедура, что у RSVP (rsvp-reader/scripts/install-rpk-notify.sh):
# Mi Fitness держит браслет, поэтому на время установки он ОТКЛЮЧАЕТСЯ и потом возвращается.
# Тапы шлются только в Notify и в системном выборе файла — иначе скрипт останавливается.
# Использование: tools/install-notify.sh dist/com.klodik.band.debug.X.Y.Z.rpk
set -u
cd "$(dirname "$0")/.."
ADB="${ADB:-$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe}"
RPK="$1"
NAME="Klodik-band-$(basename "$RPK" .rpk | sed 's/.*debug\.//').rpk"
WEAR=com.xiaomi.wearable
NOTIFY=com.mc.xiaomi1
LISTENER=$WEAR/com.xiaomi.wearable.home.devices.ble.sync.NotifySyncService

uidump() {
  MSYS_NO_PATHCONV=1 "$ADB" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 "$ADB" shell cat /sdcard/ui.xml
}
front() { "$ADB" shell dumpsys window | grep -m1 mCurrentFocus; }
guard() {
  front | grep -qE "$NOTIFY|documentsui" || { echo "СТОП: на экране не Notify ($(front)) — тапы не шлю"; exit 2; }
}
tap() { guard; "$ADB" shell input tap "$1" "$2"; }
swipe() { guard; "$ADB" shell input swipe "$@"; }
tapt() {
  local b x
  b=$(uidump | grep -oE "text=\"$1\"[^>]*bounds=\"\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]\"" | head -1 | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]')
  [ -z "$b" ] && { echo "tapt: «$1» не найдено"; return 1; }
  x=$(echo "$b" | sed -E 's/\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]/\1 \2 \3 \4/' | awk '{print int(($1+$3)/2)" "int(($2+$4)/2)}')
  tap $x
}
uitext() { uidump | grep -oE 'text="[^"]+"' | sed 's/text=//' | tr '\n' ' '; echo; }

restore() {
  "$ADB" shell am force-stop $NOTIFY
  "$ADB" shell pm enable $WEAR >/dev/null
  sleep 1
  MSYS_NO_PATHCONV=1 "$ADB" shell cmd notification allow_listener $LISTENER
  "$ADB" shell monkey -p $WEAR -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 2
  "$ADB" shell input keyevent KEYCODE_HOME
  echo "Mi Fitness возвращён: listener=$("$ADB" shell settings get secure enabled_notification_listeners | tr ':' '\n' | grep -c wearable)" \
       "привязок=$("$ADB" shell dumpsys companiondevice | grep -c "mPackageName='$WEAR', mDeviceMacAddress=")"
}
trap restore EXIT

MSYS_NO_PATHCONV=1 "$ADB" push "$(cygpath -w "$RPK")" "/sdcard/Download/$NAME" | tail -1
"$ADB" shell pm disable-user --user 0 $WEAR >/dev/null
"$ADB" shell monkey -p $NOTIFY -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 12
tap 970 2140; sleep 2   # вкладка «Устройство» (экран 1080×2340)
for i in 1 2 3; do uidump | grep -q 'text="Стороннее приложение"' && break; swipe 540 1700 540 700 300; sleep 1; done
tapt "Стороннее приложение"; sleep 8
tap 963 2097; sleep 3   # кнопка загрузки файла
uidump | grep -q "text=\"$NAME\"" || { tapt "Download"; sleep 2; }
for i in 1 2 3 4 5; do uidump | grep -q "text=\"$NAME\"" && break; swipe 540 1800 540 600 300; sleep 1.5; done
tapt "$NAME"; sleep 4
uitext | grep -q "Действительный файл приложения" || echo "ВНИМАНИЕ: Notify не подтвердил файл"
tapt "Установить"
for i in $(seq 1 15); do
  sleep 4
  R=$(uidump | grep -oE 'text="(Обновление завершено|Установка завершена|[^"]*не удалось[^"]*|[^"]*нет связи[^"]*)"' | head -1)
  [ -n "$R" ] && break
done
echo "Результат: ${R:-нет ответа}"
echo "Экран: $(uitext | head -c 400)"
