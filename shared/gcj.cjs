'use strict';

// GCJ-02, which Amap uses, is WGS84 with an offset of up to several hundred metres that depends on the place.
const AXIS = 6378245;
const ECCENTRICITY = 0.00669342162296594323;
const sine = (value) => Math.sin(value * Math.PI);
function offsetAt(lat, lng) {
  const [x, y] = [lng - 105, lat - 35];
  const shared = ((20 * sine(6 * x) + 20 * sine(2 * x)) * 2) / 3;
  const north =
    -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + shared +
    ((20 * sine(y) + 40 * sine(y / 3)) * 2) / 3 + ((160 * sine(y / 12) + 320 * sine(y / 30)) * 2) / 3;
  const east =
    300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + shared +
    ((20 * sine(x) + 40 * sine(x / 3)) * 2) / 3 + ((150 * sine(x / 12) + 300 * sine(x / 30)) * 2) / 3;
  const angle = (lat * Math.PI) / 180;
  const bend = 1 - ECCENTRICITY * Math.sin(angle) ** 2;
  return {
    lat: (north * 180) / (((AXIS * (1 - ECCENTRICITY)) / (bend * Math.sqrt(bend))) * Math.PI),
    lng: (east * 180) / ((AXIS / Math.sqrt(bend)) * Math.cos(angle) * Math.PI),
  };
}
const toAmap = (lat, lng) => ({ lat: lat + offsetAt(lat, lng).lat, lng: lng + offsetAt(lat, lng).lng });
const fromAmap = (lat, lng) => ({ lat: lat - offsetAt(lat, lng).lat, lng: lng - offsetAt(lat, lng).lng });

module.exports = { toAmap, fromAmap };
