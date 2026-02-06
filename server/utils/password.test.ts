import { hashPassword, validatePassword, verifyPassword } from "./password";

describe("password", () => {
  it("hashes and verifies a password", async () => {
    const password = "Password123";
    const digest = await hashPassword(password);

    expect(digest.startsWith("scrypt$v1$")).toBe(true);
    await expect(verifyPassword(password, digest)).resolves.toBe(true);
    await expect(verifyPassword("Password124", digest)).resolves.toBe(false);
  });

  it("rejects weak passwords", () => {
    expect(() => validatePassword("short1")).toThrow();
    expect(() => validatePassword("onlyletters")).toThrow();
    expect(() => validatePassword("123456789")).toThrow();
  });
});
