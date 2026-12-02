import {
  ReportUserCommentSchema,
  ReportUserReason,
} from "@caret/schemas/users";
import { createForm } from "@tanstack/solid-form";

import { AnimatedModal } from "#shared/components/common/animated-modal/AnimatedModal.tsx";
import { Captcha } from "#shared/components/ui/form/Captcha.tsx";
import { LabeledField } from "#shared/components/ui/form/LabeledField.tsx";
import { SubmitButton } from "#shared/components/ui/form/SubmitButton.tsx";
import { TextareaField } from "#shared/components/ui/form/TextareaField.tsx";
import {
  allFieldsMandatory,
  fromSchema,
} from "#shared/components/ui/form/utils.ts";
import Select from "#shared/components/ui/Select.tsx";
import { withLoaderBar } from "#shared/states/loader-bar.ts";
import { hideModal } from "#shared/states/modals.ts";
import {
  showErrorNotification,
  showNoticeNotification,
  showSuccessNotification,
} from "#shared/states/notifications.ts";

import { operation } from "../../../data/operations";
import { getUserToReport, setUserToReport } from "../state/user-report";

export function UserReportModal() {
  const form = createForm(() => ({
    defaultValues: {
      uid: getUserToReport()?.uid ?? "",
      reason: "Inappropriate name",
      comment: "",
      captcha: "",
    },
    onSubmit: async ({ value }) => {
      try {
        await apply(value);
        form.reset();
      } finally {
        form.setFieldValue("captcha", "");
      }
    },
    onSubmitInvalid: () => {
      showNoticeNotification("Please fill in all fields");
    },
    validators: {
      onChange: allFieldsMandatory(),
    },
  }));
  return (
    <AnimatedModal
      modalClass="max-w-3xl"
      id="UserReport"
      mode="dialog"
      title={`Report user ${getUserToReport()?.name}`}
    >
      <p>
        Please report users responsibly and add comments in English only. Misuse
        may result in you losing access to this feature.
      </p>

      <form
        class="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="reason"
          children={(field) => (
            <LabeledField label="reason">
              <Select
                label="Report reason"
                options={[
                  { value: "Inappropriate name", text: "Inappropriate name" },
                  { value: "Inappropriate bio", text: "Inappropriate bio" },
                  {
                    value: "Inappropriate social links",
                    text: "Inappropriate social links",
                  },
                  ...[
                    !getUserToReport()?.lbOptOut
                      ? {
                          value: "Suspected cheating",
                          text: "Suspected cheating",
                        }
                      : undefined,
                  ],
                ].filter((it) => it !== undefined)}
                selected={field().state.value}
                onChange={(val) => field().handleChange(val as string)}
                settings={{ showSearch: false }}
              />
            </LabeledField>
          )}
        />

        <form.Field
          name="comment"
          validators={{ onChange: fromSchema(ReportUserCommentSchema) }}
          children={(field) => (
            <LabeledField label="comment">
              <div class="relative">
                <TextareaField
                  field={field}
                  class="bg-bg-secondary min-h-50 w-full rounded p-2 text-text"
                  autocomplete="off"
                />
                <div
                  class={`absolute right-2 bottom-2 text-xs ${250 - field().state.value.length < 0 ? "text-error" : "text-sub"}`}
                >
                  {250 - field().state.value.length}
                </div>
              </div>
            </LabeledField>
          )}
        />
        <form.Field
          name="captcha"
          children={(field) => <Captcha field={field} action="user-report" />}
        />
        <SubmitButton form={form} text="report" class="w-full" />
      </form>
    </AnimatedModal>
  );
}

async function apply(options: {
  uid: string;
  reason: string;
  comment: string;
  captcha: string;
}): Promise<void> {
  const { uid, reason, comment, captcha } = options;

  const response = await withLoaderBar(async () =>
    operation("users.report", {
      body: {
        uid,
        reason: reason as ReportUserReason,
        comment,
        captcha,
      },
    }),
  );

  if (!response.ok) {
    showErrorNotification("Failed to report user", { operation: response });
    return;
  }

  showSuccessNotification("Report submitted. Thank you!");
  setUserToReport(null);
  hideModal("UserReport");
}
