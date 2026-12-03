import { RequireConfiguration } from "@caret/contracts/require-configuration/index";
import { Configuration } from "@caret/schemas/configuration";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import type { EndpointMetadata } from "@caret/contracts/util/api";
import { verifyConfiguration } from "../../src/policies/configuration";
import ApiError from "../../src/utils/error";
import { enableApiErrorExpects } from "../__testData__/api-error";

enableApiErrorExpects();
type TestRequest = {
  tsRestRoute: { metadata: EndpointMetadata };
  ctx?: { configuration: Partial<Configuration> };
};

/** The configuration gate every transport runs before a service. */
function invoke(req: TestRequest, next: (error?: unknown) => void): void {
  const metadata = req.tsRestRoute.metadata;
  try {
    if (metadata.requireConfiguration !== undefined) {
      verifyConfiguration(req.ctx?.configuration as Configuration, metadata);
    }
  } catch (error) {
    next(error);
    return;
  }
  next();
}

describe("configuration policy", async () => {
  const next = vi.fn();

  beforeEach(() => {
    next.mockClear();
  });
  afterEach(() => {
    //next function must only be called once
    expect(next).toHaveBeenCalledOnce();
  });

  it("should pass without requireConfiguration", async () => {
    const req: TestRequest = { tsRestRoute: { metadata: {} } };

    invoke(req, next);

    expect(next).toHaveBeenCalledWith();
  });
  it("should pass for enabled configuration", async () => {
    const req = givenRequest({ path: "maintenance" }, { maintenance: true });

    invoke(req, next);

    expect(next).toHaveBeenCalledWith();
  });
  it("should pass for enabled configuration with complex path", async () => {
    const req = givenRequest(
      { path: "users.xp.streak.enabled" },
      { users: { xp: { streak: { enabled: true } as any } as any } as any },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith();
  });
  it("should fail for disabled configuration", async () => {
    const req = givenRequest({ path: "maintenance" }, { maintenance: false });

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(
        new ApiError(503, "This endpoint is currently unavailable."),
      ),
    );
  });
  it("should fail for disabled configuration and custom message", async () => {
    const req = givenRequest(
      { path: "maintenance", invalidMessage: "Feature not enabled." },
      { maintenance: false },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(new ApiError(503, "Feature not enabled.")),
    );
  });
  it("should fail for invalid path", async () => {
    const req = givenRequest({ path: "invalid.path" as any }, {});

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(
        new ApiError(500, 'Invalid configuration path: "invalid.path"'),
      ),
    );
  });
  it("should fail for undefined value", async () => {
    const req = givenRequest(
      { path: "admin.endpointsEnabled" },
      { admin: {} as any },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(
        new ApiError(
          500,
          'Required configuration doesnt exist: "admin.endpointsEnabled"',
        ),
      ),
    );
  });
  it("should fail for null value", async () => {
    const req = givenRequest(
      { path: "admin.endpointsEnabled" },
      { admin: { endpointsEnabled: null as any } },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(
        new ApiError(
          500,
          'Required configuration doesnt exist: "admin.endpointsEnabled"',
        ),
      ),
    );
  });
  it("should fail for non booean value", async () => {
    const req = givenRequest(
      { path: "admin.endpointsEnabled" },
      { admin: { endpointsEnabled: "disabled" as any } },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(
        new ApiError(
          500,
          'Required configuration is not a boolean: "admin.endpointsEnabled"',
        ),
      ),
    );
  });
  it("should pass for multiple configurations", async () => {
    const req = givenRequest(
      [{ path: "maintenance" }, { path: "admin.endpointsEnabled" }],
      { maintenance: true, admin: { endpointsEnabled: true } },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith();
  });
  it("should fail for multiple configurations", async () => {
    const req = givenRequest(
      [
        { path: "maintenance", invalidMessage: "maintenance mode" },
        { path: "admin.endpointsEnabled", invalidMessage: "admin disabled" },
      ],
      { maintenance: true, admin: { endpointsEnabled: false } },
    );

    invoke(req, next);

    expect(next).toHaveBeenCalledWith(
      expect.toMatchApiError(new ApiError(503, "admin disabled")),
    );
  });
});

function givenRequest(
  requireConfiguration: RequireConfiguration | RequireConfiguration[],
  configuration: Partial<Configuration>,
): TestRequest {
  return {
    tsRestRoute: { metadata: { requireConfiguration } },
    ctx: { configuration: configuration },
  };
}
