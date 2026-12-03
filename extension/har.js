// Minimal HAR 1.2. Omit cookies, raw headers, query parameters and response content.
function har(rows) {
  return {
    log: {
      version: "1.2",
      creator: { name: "Faultline", version: "2.0.0" },
      entries: rows.map((r) => ({
        startedDateTime: new Date(r.time ?? 0).toISOString(),
        time: r.ms ?? 0,
        request: {
          method: r.method,
          url: r.url || r.origin + r.path,
          httpVersion: "",
          cookies: [],
          headers: [],
          queryString: [],
          headersSize: -1,
          bodySize: -1,
        },
        response: {
          status: r.status || 0,
          statusText: "",
          httpVersion: "",
          cookies: [],
          headers: [],
          content: { size: r.bytes ?? 0, mimeType: "" },
          redirectURL: "",
          headersSize: -1,
          bodySize: r.bytes ?? -1,
          _transferSize: r.bytes ?? -1,
        },
        cache: {},
        timings: { send: 0, wait: r.ms ?? 0, receive: 0 },
        _resourceType: r.type,
      })),
    },
  }
}
if (typeof module !== "undefined") module.exports = har
