import { convertToCSV } from "@/lib/csv";

describe("convertToCSV", () => {
  it("returns empty string for empty array", () => {
    expect(convertToCSV([])).toBe("");
  });

  it("generates correct headers from first row", () => {
    const rows = [{ a: 1, b: "hello" }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    // Headers are now always quoted for safety
    expect(lines[0]).toBe('"a","b"');
  });

  it("formats string values with quotes", () => {
    const rows = [{ name: "John Doe" }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe('"John Doe"');
  });

  it("escapes double quotes in strings", () => {
    const rows = [{ name: 'He said "hello"' }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe('"He said ""hello"""');
  });

  it("formats numbers without quotes", () => {
    const rows = [{ value: 42.5 }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe("42.5");
  });

  it("formats null and undefined as empty", () => {
    const rows = [{ a: null, b: undefined }] as unknown as Record<string, unknown>[];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe(",");
  });

  it("formats boolean values", () => {
    const rows = [{ active: true, deleted: false }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe("true,false");
  });

  it("handles commas inside string values (RFC 4180)", () => {
    const rows = [{ name: "Doe, John", city: "London" }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines[1]).toBe('"Doe, John","London"');
  });

  it("handles newlines inside string values", () => {
    const rows = [{ note: "line1\nline2" }];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    // The value is quoted so the newline is embedded within quotes
    expect(lines[1]).toBe('"line1');
    // Full output preserves the value
    expect(csv).toContain('"line1\nline2"');
  });

  it("handles multiple rows", () => {
    const rows = [
      { id: 1, name: "Alice" },
      { id: 2, name: "Bob" },
    ];
    const csv = convertToCSV(rows);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(3); // header + 2 data rows
    expect(lines[0]).toBe('"id","name"');
    expect(lines[1]).toBe('1,"Alice"');
    expect(lines[2]).toBe('2,"Bob"');
  });

  describe("formula injection protection", () => {
    it("prefixes = with tab", () => {
      const rows = [{ name: "=cmd('calc')" }];
      const csv = convertToCSV(rows);
      expect(csv).toContain('\t=cmd');
    });
    it("prefixes + with tab", () => {
      const rows = [{ name: "+1234" }];
      const csv = convertToCSV(rows);
      expect(csv).toContain('\t+1234');
    });
    it("prefixes - with tab", () => {
      const rows = [{ name: "-1234" }];
      const csv = convertToCSV(rows);
      expect(csv).toContain('\t-1234');
    });
    it("prefixes @ with tab", () => {
      const rows = [{ name: "@SUM(A1)" }];
      const csv = convertToCSV(rows);
      expect(csv).toContain('\t@SUM');
    });
  });

  describe("special value handling", () => {
    it("handles NaN as empty value", () => {
      const rows = [{ value: NaN }];
      const csv = convertToCSV(rows);
      // NaN is non-finite, so formatCSVValue returns ""
      // The CSV line should be the header followed by an empty data field
      const lines = csv.split("\n");
      expect(lines[1]).toBe("");
    });
  });
});
