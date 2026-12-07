#!/bin/bash
# Builds the Robotik Enterprise API with the JDK only (no Maven needed) and runs the tests.
#   ./build.sh            compile + package build/robotik-enterprise-api.jar (+ lib/)
#   ./build.sh test       also run the tests (needs PostgreSQL; see enterprise/MANUAL.md section 10)
set -euo pipefail
cd "$(dirname "$0")"
PGJDBC_VERSION=42.7.4
PGJDBC_SHA256=188976721ead8e8627eb6d8389d500dccc0c9bebd885268a3047180274a6031e
JAR=lib/postgresql-${PGJDBC_VERSION}.jar
mkdir -p lib build/classes build/test-classes
if [ ! -f "$JAR" ]; then
  echo "Downloading PostgreSQL JDBC driver ${PGJDBC_VERSION}"
  curl -fsSL -o "$JAR" "https://github.com/pgjdbc/pgjdbc/releases/download/REL${PGJDBC_VERSION}/postgresql-${PGJDBC_VERSION}.jar" \
    || curl -fsSL -o "$JAR" "https://repo1.maven.org/maven2/org/postgresql/postgresql/${PGJDBC_VERSION}/postgresql-${PGJDBC_VERSION}.jar"
fi
echo "${PGJDBC_SHA256}  ${JAR}" | sha256sum -c - >/dev/null || { echo "Checksum of $JAR does not match. Delete it and try again."; exit 1; }
rm -rf build/classes/* build/test-classes/*
javac --release 21 -encoding UTF-8 -Xlint:unchecked -cp "$JAR" -d build/classes $(find src/main/java -name '*.java')
cp -r src/main/resources/* build/classes/
cat > build/MANIFEST.MF <<MF
Main-Class: ng.robotikfix.enterprise.App
Class-Path: lib/postgresql-${PGJDBC_VERSION}.jar
MF
jar --create --file build/robotik-enterprise-api.jar --manifest build/MANIFEST.MF -C build/classes .
mkdir -p build/lib && cp "$JAR" build/lib/
echo "Built build/robotik-enterprise-api.jar"
if [ "${1:-}" = "test" ]; then
  javac --release 21 -encoding UTF-8 -cp "build/classes:$JAR" -d build/test-classes $(find src/test/java -name '*.java')
  java -cp "build/test-classes:build/classes:$JAR" ng.robotikfix.enterprise.TestMain
fi
