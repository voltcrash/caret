import { describe, it, expect, afterEach, vi } from "vite-plus/test";
import { setup } from "../../__testData__/controller-test";
import * as PsaDal from "../../../src/dal/psa";
import { newId } from "../../../src/utils/id";

const { mockApp, uid } = setup();

describe("Psa Controller", () => {
  describe("get psa", () => {
    const getPsaMock = vi.spyOn(PsaDal, "get");

    afterEach(() => {
      getPsaMock.mockClear();
    });

    it("get psas without authorization", async () => {
      const psaOne: PsaDal.DBPSA = {
        _id: newId(),
        message: "test2",
        date: 1000,
        level: 1,
        sticky: true,
      };
      const psaTwo: PsaDal.DBPSA = {
        _id: newId(),
        message: "test2",
        date: 2000,
        level: 2,
        sticky: false,
      };
      getPsaMock.mockResolvedValue([psaOne, psaTwo]);

      const { body } = await mockApp.get("/psas").expect(200);

      expect(body).toEqual({
        message: "PSAs retrieved",
        data: [
          {
            _id: psaOne._id,
            date: 1000,
            level: 1,
            message: "test2",
            sticky: true,
          },
          {
            _id: psaTwo._id,
            date: 2000,
            level: 2,
            message: "test2",
            sticky: false,
          },
        ],
      });
    });
    it("get psas with authorization", async () => {
      await mockApp
        .get("/psas")
        .set("Authorization", `Bearer ${uid}`)
        .expect(200);
    });
  });
});
