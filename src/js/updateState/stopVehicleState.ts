// A stop-monitoring refresh only writes route keys for routes with a bus approaching now, and the
// state is merged, so before applying a refresh drop the refreshed stops from every route's map.
// Otherwise a route's last bus stays on the card after it has passed.
// Stops whose call failed aren't in refreshedStopIds, so they keep their last known vehicles.
export function withoutRefreshedStops(prevState: Record<string, unknown>, refreshedStopIds: string[],
                                      stopSortedSuffix: string): Record<string, unknown> {
    const newState = {...prevState}
    Object.entries(newState).forEach(([key, stopsToVehicles]) => {
        if (key.endsWith(stopSortedSuffix) && stopsToVehicles instanceof Map) {
            newState[key] = new Map([...stopsToVehicles].filter(([stopId]) => !refreshedStopIds.includes(stopId)))
        }
    })
    return newState
}
