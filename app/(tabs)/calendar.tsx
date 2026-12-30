import {
  StyleSheet,
  View,
  ScrollView,
  Platform,
  StatusBar,
  KeyboardAvoidingView,
  Keyboard,
  TouchableWithoutFeedback,
  Image,
} from "react-native";
import { Calendar } from "react-native-calendars";
import { SafeAreaView, SafeAreaProvider } from "react-native-safe-area-context";
import DayView from "@/components/dayView/DayView";
import { useTheme, type MD3Theme, Divider, Text } from "react-native-paper";
import {
  useSelectedDate,
  useCalendarFilters,
  useThemeColor,
  usePredictionChoice,
  usePredictedCycle,
} from "@/stores/calendar-storage";
import CalendarHeader from "@/components/calendar/CalendarHeader";
import CustomDay from "@/components/calendar/CustomDay";
import { useMarkedDates } from "@/hooks/useMarkedDates";
import { PREDICTION_FILTER } from "@/db/selectedFilters";
import { CyclePredictionColor, SpecialtyFilterColor } from "@/constants/Colors";
import FadeInView from "@/components/animations/FadeInView";
import {
  birthControlOptions,
  anyBirthControlOption,
} from "@/constants/BirthControlTypes";
import { useSelectToday } from "@/hooks/useSelectToday";

export default function FlowCalendar() {
  // access state management
  const { date, setDate } = useSelectedDate();
  const { selectedFilters } = useCalendarFilters();
  const { predictionChoice } = usePredictionChoice();
  const { predictedCycle } = usePredictedCycle();
  // can also be used like this
  // const selectedDate = useSelectedDate().date

  const { markedDates } = useMarkedDates(selectedFilters);
  const theme = useTheme();
  const styles = makeStyles({ theme });

  const { today, calendarKey, selectDate, jumpToToday } =
    useSelectToday(setDate);

  const dismissKeyboard = () => {
    Keyboard.dismiss();
  };

  const { themeColor } = useThemeColor();
  const themeKey = `${theme.dark ? "dark" : "light"}-${themeColor}`;

  return (
    <FadeInView duration={200} backgroundColor={theme.colors.background}>
      <SafeAreaProvider>
        <TouchableWithoutFeedback onPress={dismissKeyboard}>
          <KeyboardAvoidingView style={{ flex: 1 }}>
            <SafeAreaView style={styles.container}>
              <ScrollView
                contentContainerStyle={{
                  flexGrow: 1,
                  backgroundColor: theme.colors.background,
                }}
                automaticallyAdjustKeyboardInsets={true}
              >
                <View
                  key={themeKey}
                  style={{
                    backgroundColor: theme.colors.background,
                    padding: 4,
                  }}
                >
                  <Calendar
                    allowSelectionOutOfRange={false}
                    key={calendarKey}
                    renderHeader={(date: object) => (
                      <CalendarHeader onJumpToToday={jumpToToday} date={date} />
                    )}
                    maxDate={today}
                    dayComponent={CustomDay as React.ComponentType<unknown>}
                    markedDates={{
                      ...markedDates,
                      [date]: {
                        ...(markedDates?.[date] ?? {}),
                        selected: true,
                        selectedColor: theme.colors.primary,
                        selectedTextColor: theme.colors.onPrimary,
                      },
                    }}
                    enableSwipeMonths={true}
                    onDayPress={(day: { dateString: string }) =>
                      selectDate(day.dateString)
                    }
                    theme={{
                      calendarBackground: theme.colors.background,
                      textSectionTitleColor: theme.colors.secondary,
                      selectedDayBackgroundColor: theme.colors.primary,
                      selectedDayTextColor: theme.colors.onPrimary,
                      todayTextColor: theme.colors.primary,
                      dayTextColor: theme.colors.onBackground,
                      textDisabledColor: theme.colors.surfaceVariant,
                      arrowColor: theme.colors.primary,
                      textDayFontFamily: "monospace",
                      textDayHeaderFontFamily: "monospace",
                      textDayFontSize: 16,
                      textDayHeaderFontSize: 16,
                    }}
                  />
                  <Divider />
                  <View style={styles.legendContainer}>
                    {selectedFilters.map((filter, _index) => (
                      <View
                        key={filter}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          padding: 4,
                        }}
                      >
                        {filter === "Flow" ? (
                          <Image
                            source={require("@/assets/images/flow_gradient_circle.png")}
                            style={{
                              width: 16,
                              height: 16,
                              borderRadius: 8,
                              marginRight: 8,
                            }}
                          />
                        ) : filter === anyBirthControlOption ||
                          birthControlOptions.includes(filter) ? (
                          <Text
                            style={{
                              fontSize: 16,
                              marginRight: 8,
                              color: theme.colors.primary,
                            }}
                          >
                            ★
                          </Text>
                        ) : filter === "Intercourse" ? (
                          <Text
                            style={{
                              fontSize: 16,
                              marginRight: 8,
                              color: theme.colors.error,
                            }}
                          >
                            ♥
                          </Text>
                        ) : filter === PREDICTION_FILTER ? (
                          <View
                            style={{
                              width: 16,
                              height: 16,
                              backgroundColor: CyclePredictionColor,
                              borderRadius: 8,
                              marginRight: 8,
                            }}
                          />
                        ) : (
                          <View
                            style={{
                              width: 16,
                              height: 16,
                              backgroundColor: SpecialtyFilterColor,
                              borderRadius: 8,
                              marginRight: 8,
                            }}
                          />
                        )}
                        <Text>{filter}</Text>
                      </View>
                    ))}
                  </View>
                  {selectedFilters.includes(PREDICTION_FILTER) &&
                    predictionChoice &&
                    predictedCycle.length > 0 && (
                      <View
                        style={{
                          padding: 8,
                          backgroundColor: theme.colors.surfaceVariant,
                          borderRadius: 4,
                          margin: 4,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontStyle: "italic",
                            textAlign: "center",
                            color: theme.colors.onSurfaceVariant,
                          }}
                        >
                          Showing predicted cycles (estimates based on your
                          data)
                        </Text>
                      </View>
                    )}
                  <Divider />
                </View>
                <View>{date && <DayView />}</View>
              </ScrollView>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </TouchableWithoutFeedback>
      </SafeAreaProvider>
    </FadeInView>
  );
}

const makeStyles = ({ theme }: { theme: MD3Theme }) =>
  StyleSheet.create({
    container: {
      backgroundColor: theme.colors.background,
      flex: 1,
      paddingTop: StatusBar.currentHeight,
      // Since iOS bar uses absolute positon for blur affect, we have to adjust padding to bottom of container
      paddingBottom: Platform.select({
        ios: 60,
        default: 0,
      }),
    },
    legendContainer: {
      padding: 8,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-around",
    },
  });
