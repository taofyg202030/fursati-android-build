#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

REPO="$HOME/projects/fursati-development"
BRANCH="feature/referrals-app-integration"
APK_NAME="Fursati-Referrals-debug.apk"

fail() { printf '\n[خطأ] %s\n' "$*" >&2; exit 1; }
step() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

[ -d "$REPO/.git" ] || fail "لم أجد المشروع في $REPO"
command -v git >/dev/null 2>&1 || fail "Git غير مثبت"
command -v node >/dev/null 2>&1 || fail "Node.js غير مثبت"
command -v npm >/dev/null 2>&1 || fail "npm غير متاح"
command -v java >/dev/null 2>&1 || fail "Java غير مثبت"

cd "$REPO"
if [ -n "$(git status --porcelain)" ]; then
  fail "توجد تعديلات محلية. لم أغيّر أي ملف؛ احفظها أو أزلها أولاً."
fi

step "جلب نسخة الإحالات من GitHub"
git fetch origin "$BRANCH"
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git switch "$BRANCH"
  git pull --ff-only origin "$BRANCH"
else
  git switch --create "$BRANCH" --track "origin/$BRANCH"
fi

step "تثبيت حزم التطبيق"
npm install --no-audit --no-fund --no-package-lock

step "فحص وبناء واجهة التطبيق"
npm run build

step "مزامنة Capacitor مع Android"
npx cap sync android

SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/android-sdk}}"
[ -d "$SDK_DIR" ] || {
  for candidate in "$HOME/Android/Sdk" "/data/data/com.termux/files/home/android-sdk"; do
    if [ -d "$candidate" ]; then SDK_DIR="$candidate"; break; fi
  done
}
[ -d "$SDK_DIR" ] || fail "لم أجد Android SDK. المسار المتوقع: $HOME/android-sdk"
mkdir -p android
if [ ! -f android/local.properties ]; then
  printf 'sdk.dir=%s\n' "$SDK_DIR" > android/local.properties
fi

step "بناء APK تجريبي"
cd android
chmod +x ./gradlew
AAPT2=""
for candidate in "$SDK_DIR/build-tools/34.0.0/aapt2" "$SDK_DIR/build-tools/36.0.0/aapt2"; do
  if [ -x "$candidate" ]; then AAPT2="$candidate"; break; fi
done
if [ -n "$AAPT2" ]; then
  ./gradlew --no-daemon -Pandroid.aapt2FromMavenOverride="$AAPT2" assembleDebug
else
  ./gradlew --no-daemon assembleDebug
fi

APK="$REPO/android/app/build/outputs/apk/debug/app-debug.apk"
[ -s "$APK" ] || fail "انتهى Gradle دون إنشاء ملف APK"

step "نسخ APK إلى التنزيلات"
if command -v termux-setup-storage >/dev/null 2>&1 && [ ! -d "$HOME/storage/shared" ]; then
  termux-setup-storage || true
fi
if [ -d "$HOME/storage/shared" ]; then
  mkdir -p "$HOME/storage/shared/Download"
fi
if [ -d "$HOME/storage/shared/Download" ]; then
  cp -f "$APK" "$HOME/storage/shared/Download/$APK_NAME"
  printf '\n\033[1;32mتم البناء بنجاح\033[0m\nالملف: Download/%s\n' "$APK_NAME"
else
  printf '\n\033[1;32mتم البناء بنجاح\033[0m\nلم يُمنح Termux إذن التخزين؛ الملف هنا:\n%s\n' "$APK"
fi
