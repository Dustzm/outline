import { detectLanguage } from "./language";

describe("detectLanguage", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("maps zh-Hans locales to zh_CN", () => {
    jest
      .spyOn(window.navigator, "language", "get")
      .mockReturnValue("zh-Hans-CN");
    jest
      .spyOn(window.navigator, "languages", "get")
      .mockReturnValue(["zh-Hans-CN"]);

    expect(detectLanguage()).toBe("zh_CN");
  });

  it("maps zh-Hant locales to zh_TW", () => {
    jest
      .spyOn(window.navigator, "language", "get")
      .mockReturnValue("zh-Hant-TW");
    jest
      .spyOn(window.navigator, "languages", "get")
      .mockReturnValue(["zh-Hant-TW"]);

    expect(detectLanguage()).toBe("zh_TW");
  });

  it("uses navigator.languages in priority order", () => {
    jest.spyOn(window.navigator, "language", "get").mockReturnValue("en-US");
    jest
      .spyOn(window.navigator, "languages", "get")
      .mockReturnValue(["fr-CA", "en-US"]);

    expect(detectLanguage()).toBe("fr_FR");
  });

  it("falls back to provided locale when browser locale is unsupported", () => {
    jest.spyOn(window.navigator, "language", "get").mockReturnValue("xx-YY");
    jest
      .spyOn(window.navigator, "languages", "get")
      .mockReturnValue(["xx-YY"]);

    expect(detectLanguage("zh_CN")).toBe("zh_CN");
  });
});
